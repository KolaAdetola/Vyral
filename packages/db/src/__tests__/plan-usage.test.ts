/**
 * Plan usage (packages/shared/src/plans.ts) is counted inside a transaction on workspaceDb(), in
 * apps/web/src/lib/posts.ts. This checks, on a real Postgres, that the workspace scope still
 * applies inside that transaction (so A never counts B's posts), and the new columns' defaults.
 * Runs only with TEST_DATABASE_URL, like isolation.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("plan usage in a workspace transaction (real database)", () => {
  let db: typeof import("../index");
  const s = `plan_${Date.now()}`;
  const wsA = `${s}_a`;
  const wsB = `${s}_b`;
  const user = `${s}_user`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import("../index");
    const { prisma } = db;
    await prisma.user.create({ data: { id: user, email: `${s}@example.com` } });
    await prisma.workspace.createMany({ data: [{ id: wsA, name: "A" }, { id: wsB, name: "B", plan: "CREATOR" }] });
    for (const ws of [wsA, wsB]) {
      await prisma.video.create({
        data: { id: `${ws}_v`, workspaceId: ws, uploadedBy: user, r2Key: `ws/${ws}/v.mp4`, mimeType: "video/mp4" },
      });
    }
    // A: 2 allowance posts + 1 credit post. B: 3 allowance posts.
    await prisma.post.createMany({
      data: [
        { workspaceId: wsA, videoId: `${wsA}_v`, createdBy: user },
        { workspaceId: wsA, videoId: `${wsA}_v`, createdBy: user },
        { workspaceId: wsA, videoId: `${wsA}_v`, createdBy: user, paidWithCredit: true },
        { workspaceId: wsB, videoId: `${wsB}_v`, createdBy: user },
        { workspaceId: wsB, videoId: `${wsB}_v`, createdBy: user },
        { workspaceId: wsB, videoId: `${wsB}_v`, createdBy: user },
      ],
    });
  });

  afterAll(async () => {
    if (!db) return;
    await db.prisma.workspace.deleteMany({ where: { id: { in: [wsA, wsB] } } });
    await db.prisma.user.deleteMany({ where: { id: user } });
    await db.prisma.$disconnect();
  });

  it("new workspaces start on Free with no credits", async () => {
    const a = await db.prisma.workspace.findUnique({ where: { id: wsA }, select: { plan: true, creditBalance: true } });
    expect(a).toEqual({ plan: "FREE", creditBalance: 0 });
  });

  it("inside workspaceDb(A).$transaction, counts and creates stay in A", async () => {
    const month = { gte: new Date(Date.now() - 86_400_000), lt: new Date(Date.now() + 86_400_000) };
    const result = await db.workspaceDb(wsA).$transaction(async (tx) => {
      const ws = await tx.workspace.update({
        where: { id: wsA },
        data: { creditBalance: { increment: 0 } },
        select: { plan: true },
      });
      const used = await tx.post.count({ where: { createdAt: month, paidWithCredit: false } });
      // No workspaceId given: the scope must fill it in.
      const post = await tx.post.create({
        data: { videoId: `${wsA}_v`, createdBy: user } as never,
        select: { workspaceId: true },
      });
      return { plan: ws.plan, used, postWorkspace: post.workspaceId };
    });
    expect(result).toEqual({ plan: "FREE", used: 2, postWorkspace: wsA });
    expect(await db.prisma.post.count({ where: { workspaceId: wsB } })).toBe(3);
  });

  it("spending a credit can't go below zero", async () => {
    const spend = () =>
      db.prisma.workspace.updateMany({
        where: { id: wsA, creditBalance: { gt: 0 } },
        data: { creditBalance: { decrement: 1 } },
      });
    await db.prisma.workspace.update({ where: { id: wsA }, data: { creditBalance: 1 } });
    expect((await spend()).count).toBe(1);
    expect((await spend()).count).toBe(0);
    const a = await db.prisma.workspace.findUnique({ where: { id: wsA }, select: { creditBalance: true } });
    expect(a?.creditBalance).toBe(0);
  });
});
