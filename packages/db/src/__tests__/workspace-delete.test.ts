/**
 * Account deletion (apps/web/src/lib/account-deletion.ts) relies on the schema's cascades: deleting
 * a workspace removes every tenant row in it, and deleting a user removes their memberships and
 * sign-in links. This checks that on a real Postgres, and that the other workspace is untouched.
 * Runs only with TEST_DATABASE_URL, like isolation.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("deleting a workspace and its user (real database)", () => {
  let db: typeof import("../index");
  const s = `del_${Date.now()}`;

  /** One user with one workspace holding a row in every tenant table. */
  async function seed(tag: "a" | "b") {
    const { prisma } = db;
    const id = (n: string) => `${s}_${tag}_${n}`;
    await prisma.user.create({ data: { id: id("user"), email: `${s}_${tag}@example.com` } });
    await prisma.workspace.create({ data: { id: id("ws"), name: tag } });
    await prisma.membership.create({ data: { userId: id("user"), workspaceId: id("ws"), role: "ADMIN" } });
    await prisma.authAccount.create({
      data: { userId: id("user"), type: "oidc", provider: "google", providerAccountId: id("google") },
    });
    await prisma.socialAccount.create({
      data: {
        id: id("acct"),
        workspaceId: id("ws"),
        platform: "YOUTUBE",
        externalAccountId: id("UC"),
        displayName: tag,
        encryptedAccessToken: "x",
      },
    });
    await prisma.video.create({
      data: { id: id("video"), workspaceId: id("ws"), uploadedBy: id("user"), r2Key: `ws/${tag}/v.mp4`, mimeType: "video/mp4" },
    });
    await prisma.post.create({ data: { id: id("post"), workspaceId: id("ws"), videoId: id("video"), createdBy: id("user") } });
    await prisma.postTarget.create({
      data: { id: id("target"), workspaceId: id("ws"), postId: id("post"), socialAccountId: id("acct") },
    });
    await prisma.metric.create({ data: { workspaceId: id("ws"), postTargetId: id("target"), views: 5 } });
    await prisma.oAuthState.create({
      data: {
        workspaceId: id("ws"),
        userId: id("user"),
        platform: "TIKTOK",
        stateHash: id("hash"),
        encryptedCodeVerifier: "x",
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await prisma.notification.create({ data: { userId: id("user"), workspaceId: id("ws"), type: "t", payload: {} } });
    return id;
  }

  /** Rows left for one seeded user and workspace, per table. */
  async function counts(id: (n: string) => string) {
    const { prisma } = db;
    const ws = { workspaceId: id("ws") };
    return {
      user: await prisma.user.count({ where: { id: id("user") } }),
      workspace: await prisma.workspace.count({ where: { id: id("ws") } }),
      membership: await prisma.membership.count({ where: ws }),
      authAccount: await prisma.authAccount.count({ where: { userId: id("user") } }),
      socialAccount: await prisma.socialAccount.count({ where: ws }),
      video: await prisma.video.count({ where: ws }),
      post: await prisma.post.count({ where: ws }),
      postTarget: await prisma.postTarget.count({ where: ws }),
      metric: await prisma.metric.count({ where: ws }),
      oauthState: await prisma.oAuthState.count({ where: ws }),
      notification: await prisma.notification.count({ where: ws }),
    };
  }

  let a: (n: string) => string;
  let b: (n: string) => string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import("../index");
    a = await seed("a");
    b = await seed("b");
  });

  afterAll(async () => {
    if (!db) return;
    const ws = [`${s}_a_ws`, `${s}_b_ws`];
    await db.prisma.workspace.deleteMany({ where: { id: { in: ws } } });
    await db.prisma.user.deleteMany({ where: { id: { in: [`${s}_a_user`, `${s}_b_user`] } } });
    await db.prisma.$disconnect();
  });

  it("removes every row of A's workspace and user, and none of B's", async () => {
    const { prisma } = db;
    // The same transaction prismaDeletionStore.deleteRows runs.
    await prisma.$transaction([
      prisma.workspace.deleteMany({ where: { id: { in: [a("ws")] } } }),
      prisma.user.delete({ where: { id: a("user") } }),
      prisma.verificationToken.deleteMany({ where: { identifier: `${s}_a@example.com` } }),
    ]);

    const left = await counts(a);
    expect(Object.values(left).every((n) => n === 0), JSON.stringify(left)).toBe(true);

    const kept = await counts(b);
    expect(Object.values(kept).every((n) => n === 1), JSON.stringify(kept)).toBe(true);
  });
});
