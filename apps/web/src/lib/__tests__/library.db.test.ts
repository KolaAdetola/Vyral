/**
 * The library's real queries (lib/library.ts) on a real Postgres: titles, the "Posted" status,
 * which videos count as being posted, and workspace isolation. Runs only with TEST_DATABASE_URL
 * (a throwaway database with the migrations applied), like the db package's isolation tests.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("video library (real database)", () => {
  let db: typeof import("@vywal/db");
  let lib: typeof import("../library");
  const s = `lib_${Date.now()}`;
  const ws = { a: `${s}_a`, b: `${s}_b` };
  const user = `${s}_u`;
  const id = (n: string) => `${s}_${n}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import("@vywal/db");
    lib = await import("../library");
    const { prisma } = db;
    await prisma.user.create({ data: { id: user, email: `${s}@example.com` } });
    await prisma.workspace.createMany({ data: [{ id: ws.a, name: "A" }, { id: ws.b, name: "B" }] });
    await prisma.socialAccount.create({
      data: { id: id("acct"), workspaceId: ws.a, platform: "YOUTUBE", externalAccountId: id("UC"), displayName: "A", encryptedAccessToken: "x" },
    });
    const video = (vid: string, workspaceId: string, extra: object = {}) =>
      prisma.video.create({
        data: { id: id(vid), workspaceId, uploadedBy: user, r2Key: `ws/${workspaceId}/videos/${vid}.mp4`, mimeType: "video/mp4", status: "READY", ...extra },
      });
    await video("posted", ws.a, { fileName: "jollof.mp4" });
    await video("busy", ws.a, { fileName: "busy.mov" });
    await video("plain", ws.a, { fileName: "plain.mp4", thumbnailKey: `ws/${ws.a}/thumbs/plain.jpg` });
    await video("gone", ws.a, { status: "DELETED" });
    await video("other", ws.b, { fileName: "b-only.mp4" });
    const post = async (pid: string, vid: string, title: string, status: "PUBLISHED" | "QUEUED") => {
      await prisma.post.create({ data: { id: id(pid), workspaceId: ws.a, videoId: id(vid), createdBy: user, sharedTitle: title } });
      await prisma.postTarget.create({ data: { workspaceId: ws.a, postId: id(pid), socialAccountId: id("acct"), status } });
    };
    await post("p1", "posted", "Jollof, 3 ways", "PUBLISHED");
    await post("p2", "busy", "Still going", "QUEUED");
  });

  afterAll(async () => {
    if (!db) return;
    await db.prisma.workspace.deleteMany({ where: { id: { in: [ws.a, ws.b] } } });
    await db.prisma.user.deleteMany({ where: { id: user } });
    await db.prisma.$disconnect();
  });

  const ctxA = () => ({ userId: user, workspaceId: ws.a, role: "EDITOR" as const });

  it("lists A's videos only, without deleted ones, with titles and statuses", async () => {
    const items = await lib.listLibrary(ctxA());
    const byId = Object.fromEntries(items.map((i) => [i.id.replace(`${s}_`, ""), i]));
    expect(Object.keys(byId).sort()).toEqual(["busy", "plain", "posted"]);
    expect(byId.posted).toMatchObject({ title: "Jollof, 3 ways", status: "posted" });
    expect(byId.busy).toMatchObject({ title: "Still going", status: "ready" });
    expect(byId.plain).toMatchObject({ title: "plain", status: "ready", hasThumbnail: true });
  });

  it("counts a video as busy only while one of its posts is queued or posting", async () => {
    const store = lib.prismaDeleteVideoStore(ws.a);
    expect(await store.activeTargets(id("busy"))).toBe(1);
    expect(await store.activeTargets(id("posted"))).toBe(0);
  });

  it("workspace isolation: B's store can't find or delete A's video", async () => {
    const store = lib.prismaDeleteVideoStore(ws.b);
    expect(await store.find(id("plain"))).toBeNull();
    const r = await lib.deleteVideo({ userId: user, workspaceId: ws.b, role: "EDITOR" }, id("plain"), {
      store,
      storage: { delete: async () => {}, abortMultipart: async () => {} },
    });
    expect(r).toMatchObject({ ok: false, status: 404 });
    const a = await db.prisma.video.findUnique({ where: { id: id("plain") }, select: { status: true } });
    expect(a?.status).toBe("READY");
  });

  it("deleting marks the row and clears its thumbnail", async () => {
    const deleted: string[] = [];
    const r = await lib.deleteVideo(ctxA(), id("plain"), {
      store: lib.prismaDeleteVideoStore(ws.a),
      storage: { delete: async (k) => void deleted.push(k), abortMultipart: async () => {} },
    });
    expect(r).toEqual({ ok: true });
    const v = await db.prisma.video.findUnique({ where: { id: id("plain") }, select: { status: true, thumbnailKey: true } });
    expect(v).toEqual({ status: "DELETED", thumbnailKey: null });
    expect(deleted).toEqual([`ws/${ws.a}/videos/plain.mp4`, `ws/${ws.a}/thumbs/plain.jpg`]);
  });
});
