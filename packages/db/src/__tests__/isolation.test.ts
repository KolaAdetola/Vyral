/**
 * Workspace isolation (CLAUDE.md rule 1): a client scoped to workspace A can never read or write
 * workspace B's rows. Runs against a real Postgres only when TEST_DATABASE_URL is set, because CI
 * has no database yet. Point it at a throwaway database with the schema applied:
 *
 *   TEST_DATABASE_URL=postgresql://... pnpm --filter @vywal/db test
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("workspaceDb isolation (real database)", () => {
  // Imported lazily so the Prisma client picks up the test database URL.
  let db: typeof import("../index");
  const suffix = `iso_${Date.now()}`;
  const ids = {
    user: `${suffix}_user`,
    wsA: `${suffix}_ws_a`,
    wsB: `${suffix}_ws_b`,
    accountB: `${suffix}_acct_b`,
    videoB: `${suffix}_video_b`,
    postB: `${suffix}_post_b`,
    targetB: `${suffix}_target_b`,
    stateB: `${suffix}_state_b`,
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import("../index");
    const { prisma } = db;
    await prisma.user.create({ data: { id: ids.user, email: `${suffix}@example.com` } });
    await prisma.workspace.createMany({
      data: [
        { id: ids.wsA, name: "A" },
        { id: ids.wsB, name: "B" },
      ],
    });
    await prisma.socialAccount.create({
      data: {
        id: ids.accountB,
        workspaceId: ids.wsB,
        platform: "YOUTUBE",
        externalAccountId: "UC_b",
        displayName: "B channel",
        encryptedAccessToken: "x",
      },
    });
    await prisma.video.create({
      data: {
        id: ids.videoB,
        workspaceId: ids.wsB,
        uploadedBy: ids.user,
        r2Key: "ws/b/v.mp4",
        mimeType: "video/mp4",
      },
    });
    await prisma.post.create({
      data: { id: ids.postB, workspaceId: ids.wsB, videoId: ids.videoB, createdBy: ids.user },
    });
    await prisma.postTarget.create({
      data: {
        id: ids.targetB,
        workspaceId: ids.wsB,
        postId: ids.postB,
        socialAccountId: ids.accountB,
      },
    });
  });

  beforeAll(async () => {
    await db.prisma.oAuthState.create({
      data: {
        id: ids.stateB,
        workspaceId: ids.wsB,
        userId: ids.user,
        platform: "TIKTOK",
        stateHash: `${suffix}_hash_b`,
        encryptedCodeVerifier: "x",
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
  });

  afterAll(async () => {
    if (!db) return;
    await db.prisma.workspace.deleteMany({ where: { id: { in: [ids.wsA, ids.wsB] } } });
    await db.prisma.user.deleteMany({ where: { id: ids.user } });
    await db.prisma.$disconnect();
  });

  it("A cannot read B's video, account or post target", async () => {
    const a = db.workspaceDb(ids.wsA);
    expect(await a.video.findFirst({ where: { id: ids.videoB } })).toBeNull();
    expect(await a.video.findUnique({ where: { id: ids.videoB } })).toBeNull();
    expect(await a.socialAccount.findFirst({ where: { id: ids.accountB } })).toBeNull();
    expect(await a.postTarget.findFirst({ where: { id: ids.targetB } })).toBeNull();
    expect(await a.postTarget.count()).toBe(0);
  });

  it("A cannot update or delete B's rows", async () => {
    const a = db.workspaceDb(ids.wsA);
    await expect(
      a.postTarget.update({ where: { id: ids.targetB }, data: { status: "FAILED" } }),
    ).rejects.toThrow();
    const many = await a.postTarget.updateMany({
      where: { id: ids.targetB },
      data: { status: "FAILED" },
    });
    expect(many.count).toBe(0);
    const del = await a.video.deleteMany({ where: { id: ids.videoB } });
    expect(del.count).toBe(0);
    // A can't take over or close B's open upload.
    await expect(
      a.video.update({ where: { id: ids.videoB }, data: { uploadId: "hijacked", status: "FAILED" } }),
    ).rejects.toThrow();
    const video = await db.prisma.video.findUnique({ where: { id: ids.videoB } });
    expect(video?.uploadId).toBeNull();

    const target = await db.prisma.postTarget.findUnique({ where: { id: ids.targetB } });
    expect(target?.status).toBe("QUEUED");
  });

  it("A cannot write an error code onto B's post target (the worker's markError path)", async () => {
    const a = db.workspaceDb(ids.wsA);
    await expect(
      a.postTarget.update({
        where: { id: ids.targetB },
        data: { status: "FAILED", errorType: "UNKNOWN", errorMessage: "x", errorCode: "scope_not_authorized" },
      }),
    ).rejects.toThrow();
    const target = await db.prisma.postTarget.findUnique({ where: { id: ids.targetB } });
    expect(target?.errorCode).toBeNull();
    expect(target?.status).toBe("QUEUED");
  });

  it("A cannot overwrite B's account name or avatar (the TikTok profile refresh path)", async () => {
    const a = db.workspaceDb(ids.wsA);
    await expect(
      a.socialAccount.update({
        where: { id: ids.accountB },
        data: { displayName: "hijacked", avatarUrl: "https://evil.test/a.png", profileRefreshedAt: new Date() },
      }),
    ).rejects.toThrow();
    const account = await db.prisma.socialAccount.findUnique({ where: { id: ids.accountB } });
    expect(account).toMatchObject({ displayName: "B channel", avatarUrl: null, profileRefreshedAt: null });
  });

  it("create is forced into A even if B's id is passed", async () => {
    const a = db.workspaceDb(ids.wsA);
    const v = await a.video.create({
      data: {
        workspaceId: ids.wsB,
        uploadedBy: ids.user,
        r2Key: "ws/a/v.mp4",
        mimeType: "video/mp4",
      },
    });
    expect(v.workspaceId).toBe(ids.wsA);
  });

  it("A cannot find or consume B's OAuth state", async () => {
    const a = db.workspaceDb(ids.wsA);
    expect(await a.oAuthState.findFirst({ where: { stateHash: `${suffix}_hash_b` } })).toBeNull();
    const consumed = await a.oAuthState.updateMany({
      where: { stateHash: `${suffix}_hash_b`, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    expect(consumed.count).toBe(0);
  });

  it("A cannot read B's metrics snapshots", async () => {
    await db.prisma.metric.create({ data: { workspaceId: ids.wsB, postTargetId: ids.targetB, views: 5 } });
    const a = db.workspaceDb(ids.wsA);
    expect(await a.metric.findFirst({ where: { postTargetId: ids.targetB } })).toBeNull();
    expect(await a.metric.count()).toBe(0);
    expect(await db.workspaceDb(ids.wsB).metric.count({ where: { postTargetId: ids.targetB } })).toBe(1);
  });

  it("A cannot read, rename, delete or add to B's hashtag sets and recent hashtags", async () => {
    const setB = await db.prisma.hashtagSet.create({ data: { workspaceId: ids.wsB, name: "Campus life", tags: ["campus", "unilag"] } });
    await db.prisma.recentHashtag.create({ data: { workspaceId: ids.wsB, tag: "Lagos", tagKey: "lagos" } });
    const a = db.workspaceDb(ids.wsA);
    expect(await a.hashtagSet.findMany()).toEqual([]);
    expect(await a.hashtagSet.findFirst({ where: { id: setB.id } })).toBeNull();
    expect(await a.recentHashtag.findMany()).toEqual([]);
    expect((await a.hashtagSet.updateMany({ where: { id: setB.id }, data: { name: "hijacked" } })).count).toBe(0);
    expect((await a.hashtagSet.deleteMany({ where: { id: setB.id } })).count).toBe(0);
    expect((await a.recentHashtag.deleteMany({})).count).toBe(0);
    // An upsert of the same tag lands in A's own row, never on B's.
    await a.recentHashtag.upsert({
      where: { workspaceId_tagKey: { workspaceId: ids.wsB, tagKey: "lagos" } },
      create: { workspaceId: ids.wsB, tag: "lagos", tagKey: "lagos" },
      update: { usedAt: new Date(0) },
    });
    const b = db.workspaceDb(ids.wsB);
    expect(await b.hashtagSet.findFirst({ where: { id: setB.id } })).toMatchObject({ name: "Campus life" });
    expect((await b.recentHashtag.findFirst({ where: { tagKey: "lagos" } }))?.usedAt.getTime()).not.toBe(0);
    expect(await a.recentHashtag.count()).toBe(1);
  });

  it("B can still see its own rows", async () => {
    const b = db.workspaceDb(ids.wsB);
    expect(await b.postTarget.findFirst({ where: { id: ids.targetB } })).not.toBeNull();
  });
});
