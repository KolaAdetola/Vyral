import { describe, expect, it, vi } from "vitest";

vi.mock("@vywal/db", () => ({ workspaceDb: vi.fn() }));
vi.mock("@vywal/shared/server", () => ({ getStorage: vi.fn() }));

const { deleteVideo } = await import("../library");
const { libraryItem, matchesSearch, stripExtension } = await import("../library-view");
type DeleteVideoStore = import("../library").DeleteVideoStore;

const row = (over: Partial<Parameters<typeof libraryItem>[0]> = {}) => ({
  id: "v1",
  status: "READY" as const,
  fileName: "jollof-round-2.mp4",
  durationSec: 32,
  sizeBytes: BigInt(12_000_000),
  createdAt: new Date("2026-12-14T10:00:00Z"),
  thumbnailKey: "ws/a/thumbs/v1.jpg",
  latestTitle: null,
  posted: false,
  ...over,
});

describe("libraryItem", () => {
  it("titles: the latest post's title, else the file name, else the date", () => {
    expect(libraryItem(row({ latestTitle: "Jollof, 3 ways" })).title).toBe("Jollof, 3 ways");
    expect(libraryItem(row()).title).toBe("jollof-round-2");
    expect(libraryItem(row({ fileName: null })).title).toBe("Video from 14 Dec");
    expect(stripExtension("Clip.MOV")).toBe("Clip");
  });

  it("status: uploading, failed, posted once any account has it live, otherwise ready", () => {
    expect(libraryItem(row({ status: "UPLOADING" }))).toMatchObject({ status: "uploading", canPost: false });
    expect(libraryItem(row({ status: "FAILED" }))).toMatchObject({ status: "failed", canPost: false });
    expect(libraryItem(row({ posted: true }))).toMatchObject({ status: "posted", canPost: true });
    expect(libraryItem(row())).toMatchObject({ status: "ready", canPost: true, hasThumbnail: true, sizeBytes: 12_000_000 });
    expect(libraryItem(row({ thumbnailKey: null })).hasThumbnail).toBe(false);
  });

  it("search matches the title, ignoring case and spaces", () => {
    const item = libraryItem(row());
    expect(matchesSearch(item, "  JOLLOF ")).toBe(true);
    expect(matchesSearch(item, "amala")).toBe(false);
    expect(matchesSearch(item, "")).toBe(true);
  });
});

/** Two workspaces' videos; a store only sees its own, like workspaceDb. */
function world() {
  const videos: Record<string, { id: string; status: string; r2Key: string; thumbnailKey: string | null; uploadId: string | null; active: number }[]> = {
    ws_a: [
      { id: "va", status: "READY", r2Key: "ws/ws_a/videos/va.mp4", thumbnailKey: "ws/ws_a/thumbs/va.jpg", uploadId: null, active: 0 },
      { id: "va_busy", status: "READY", r2Key: "ws/ws_a/videos/vb.mp4", thumbnailKey: null, uploadId: null, active: 1 },
      { id: "va_up", status: "UPLOADING", r2Key: "ws/ws_a/videos/vu.mp4", thumbnailKey: null, uploadId: "up1", active: 0 },
    ],
    ws_b: [{ id: "vb", status: "READY", r2Key: "ws/ws_b/videos/vb.mp4", thumbnailKey: "ws/ws_b/thumbs/vb.jpg", uploadId: null, active: 0 }],
  };
  const store = (ws: string): DeleteVideoStore => ({
    find: async (id) => {
      const v = videos[ws]!.find((x) => x.id === id);
      return v ? { id: v.id, status: v.status as "READY", r2Key: v.r2Key, thumbnailKey: v.thumbnailKey, uploadId: v.uploadId } : null;
    },
    activeTargets: async (id) => videos[ws]!.find((x) => x.id === id)?.active ?? 0,
    markDeleted: async (id) => {
      const v = videos[ws]!.find((x) => x.id === id)!;
      v.status = "DELETED";
      v.thumbnailKey = null;
      v.uploadId = null;
    },
  });
  const storage = {
    delete: vi.fn<(key: string) => Promise<void>>(async () => {}),
    abortMultipart: vi.fn<(key: string, uploadId: string) => Promise<void>>(async () => {}),
  };
  const deps = (ws: string) => ({ store: store(ws), storage, log: vi.fn() });
  return { videos, storage, deps };
}

const editorA = { userId: "u", workspaceId: "ws_a", role: "EDITOR" as const };
const viewerA = { ...editorA, role: "VIEWER" as const };
const editorB = { userId: "ub", workspaceId: "ws_b", role: "EDITOR" as const };

describe("deleteVideo", () => {
  it("marks it deleted and removes the file and thumbnail from storage", async () => {
    const w = world();
    expect(await deleteVideo(editorA, "va", w.deps("ws_a"))).toEqual({ ok: true });
    expect(w.videos.ws_a![0]!.status).toBe("DELETED");
    expect(w.storage.delete.mock.calls.map((c) => c[0])).toEqual(["ws/ws_a/videos/va.mp4", "ws/ws_a/thumbs/va.jpg"]);
  });

  it("an unfinished upload is aborted too", async () => {
    const w = world();
    await deleteVideo(editorA, "va_up", w.deps("ws_a"));
    expect(w.storage.abortMultipart).toHaveBeenCalledWith("ws/ws_a/videos/vu.mp4", "up1");
  });

  it("refused while one of its posts is still being published", async () => {
    const w = world();
    expect(await deleteVideo(editorA, "va_busy", w.deps("ws_a"))).toMatchObject({ ok: false, status: 409 });
    expect(w.videos.ws_a![1]!.status).toBe("READY");
    expect(w.storage.delete).not.toHaveBeenCalled();
  });

  it("viewers can't delete, and a deleted video can't be deleted twice", async () => {
    const w = world();
    expect(await deleteVideo(viewerA, "va", w.deps("ws_a"))).toMatchObject({ ok: false, status: 403 });
    await deleteVideo(editorA, "va", w.deps("ws_a"));
    expect(await deleteVideo(editorA, "va", w.deps("ws_a"))).toMatchObject({ ok: false, status: 404 });
  });

  it("workspace isolation: B can't delete A's video, and A's files are untouched", async () => {
    const w = world();
    expect(await deleteVideo(editorB, "va", w.deps("ws_b"))).toMatchObject({ ok: false, status: 404 });
    expect(w.videos.ws_a![0]!.status).toBe("READY");
    expect(w.storage.delete).not.toHaveBeenCalled();
  });

  it("still succeeds when storage fails, and logs the keys for a clean-up", async () => {
    const w = world();
    w.storage.delete.mockRejectedValueOnce(new Error("r2 down"));
    const d = w.deps("ws_a");
    expect(await deleteVideo(editorA, "va", d)).toEqual({ ok: true });
    expect(d.log).toHaveBeenCalledWith("video file delete failed", expect.objectContaining({ videoId: "va", failed: 1 }));
  });
});
