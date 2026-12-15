import { beforeEach, describe, expect, it } from "vitest";
import { UPLOAD } from "@vywal/shared";
import { StorageError, type ObjectStorage } from "@vywal/shared/server";
import {
  abortVideoUpload,
  saveVideoThumbnail,
  completeVideoUpload,
  listVideoParts,
  signVideoParts,
  startVideoUpload,
  type UploadDeps,
  type UploadVideoRow,
  type VideoStore,
} from "../videos";

const PART = UPLOAD.partSizeBytes;
const SIZE = 2 * PART + 1000; // 3 parts: 8 MB, 8 MB, 1000 bytes

type Row = UploadVideoRow & { workspaceId: string; uploadedBy: string };

/** In-memory multipart storage that behaves like R2 for what uploads need. */
function fakeStorage() {
  const uploads = new Map<string, { key: string; mimeType: string; parts: Map<number, number> }>();
  const objects = new Map<string, { sizeBytes: number; contentType: string }>();
  let n = 0;
  const storage: ObjectStorage & { put(uploadId: string, part: number, size: number): void; uploads: typeof uploads; objects: typeof objects } = {
    driver: "r2",
    uploads,
    objects,
    put(uploadId, part, size) {
      uploads.get(uploadId)!.parts.set(part, size);
    },
    async createMultipart(key, mimeType) {
      const uploadId = `up_${++n}`;
      uploads.set(uploadId, { key, mimeType, parts: new Map() });
      return { uploadId };
    },
    async signPart(key, uploadId, partNumber) {
      return `https://storage.test/${key}?upload=${uploadId}&part=${partNumber}`;
    },
    async listParts(key, uploadId) {
      const u = uploads.get(uploadId);
      if (!u || u.key !== key) throw new StorageError("NOT_FOUND", "Upload not found");
      return [...u.parts].sort(([a], [b]) => a - b).map(([partNumber, sizeBytes]) => ({ partNumber, sizeBytes, etag: `"e${partNumber}"` }));
    },
    async completeMultipart(key, uploadId, parts) {
      const u = uploads.get(uploadId);
      if (!u) throw new StorageError("NOT_FOUND", "Upload not found");
      const sizeBytes = parts.reduce((t, p) => t + (u.parts.get(p.partNumber) ?? 0), 0);
      objects.set(key, { sizeBytes, contentType: u.mimeType });
      uploads.delete(uploadId);
    },
    async abortMultipart(_key, uploadId) {
      if (!uploads.delete(uploadId)) throw new StorageError("NOT_FOUND", "Upload not found");
    },
    async signGet(key) {
      return `https://storage.test/${key}`;
    },
    async getStream() {
      throw new Error("not used");
    },
    async head(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async putObject(key, body, contentType) {
      objects.set(key, { sizeBytes: body.length, contentType });
    },
  };
  return storage;
}

let rows: Row[];
let storage: ReturnType<typeof fakeStorage>;

/** A store that only sees one workspace's rows, like workspaceDb. */
function store(workspaceId: string): VideoStore {
  return {
    async create(data) {
      const row: Row = {
        id: `vid_${rows.length + 1}`,
        workspaceId,
        uploadedBy: data.uploadedBy,
        r2Key: "pending",
        mimeType: data.mimeType,
        sizeBytes: BigInt(data.sizeBytes),
        durationSec: Math.ceil(data.durationSec),
        status: "UPLOADING",
        uploadId: null,
      };
      rows.push(row);
      return { id: row.id };
    },
    async find(id) {
      return rows.find((r) => r.id === id && r.workspaceId === workspaceId) ?? null;
    },
    async update(id, data) {
      const row = rows.find((r) => r.id === id && r.workspaceId === workspaceId);
      if (!row) throw new Error("Record to update not found");
      Object.assign(row, data);
    },
  };
}

const ctxA = { userId: "user_a", workspaceId: "ws_a", role: "EDITOR" as const };
const ctxB = { userId: "user_b", workspaceId: "ws_b", role: "EDITOR" as const };
const depsA = (): UploadDeps => ({ store: store("ws_a"), storage });
const depsB = (): UploadDeps => ({ store: store("ws_b"), storage });
const START = { fileName: "clip.mp4", mimeType: "video/mp4" as const, sizeBytes: SIZE, durationSec: 30 };

async function startA() {
  const r = await startVideoUpload(ctxA, START, depsA());
  const row = rows.find((x) => x.id === r.videoId)!;
  return { ...r, row };
}

beforeEach(() => {
  rows = [];
  storage = fakeStorage();
});

describe("startVideoUpload", () => {
  it("opens a multipart upload, keeps its id on the video and returns the part plan", async () => {
    const { videoId, partSizeBytes, partCount, row } = await startA();
    expect({ partSizeBytes, partCount }).toEqual({ partSizeBytes: PART, partCount: 3 });
    expect(row).toMatchObject({ id: videoId, workspaceId: "ws_a", status: "UPLOADING", r2Key: `ws/ws_a/videos/${videoId}.mp4` });
    expect(row.uploadId).toBeTruthy();
    expect(storage.uploads.get(row.uploadId!)?.key).toBe(row.r2Key);
  });

  it("marks the video FAILED if storage can't open the upload", async () => {
    const broken = { ...storage, createMultipart: async () => Promise.reject(new Error("R2 down")) };
    await expect(startVideoUpload(ctxA, START, { store: store("ws_a"), storage: broken })).rejects.toThrow("R2 down");
    expect(rows[0]?.status).toBe("FAILED");
  });
});

describe("signVideoParts", () => {
  it("signs the requested parts", async () => {
    const { videoId } = await startA();
    const r = await signVideoParts(ctxA, videoId, { partNumbers: [1, 3] }, depsA());
    expect(r.ok && r.urls.map((u) => u.partNumber)).toEqual([1, 3]);
  });

  it("refuses a part beyond the plan and an upload that is no longer open", async () => {
    const { videoId, row } = await startA();
    expect(await signVideoParts(ctxA, videoId, { partNumbers: [4] }, depsA())).toMatchObject({ ok: false, status: 400 });
    row.status = "READY";
    expect(await signVideoParts(ctxA, videoId, { partNumbers: [1] }, depsA())).toMatchObject({ ok: false, status: 409 });
  });
});

describe("listVideoParts", () => {
  it("returns only parts stored at their planned size, so the rest are sent again", async () => {
    const { videoId, row } = await startA();
    storage.put(row.uploadId!, 1, PART);
    storage.put(row.uploadId!, 2, 123); // cut short
    const r = await listVideoParts(ctxA, videoId, depsA());
    expect(r).toEqual({ ok: true, state: "UPLOADING", partSizeBytes: PART, partCount: 3, uploaded: [1] });
  });

  it("an upload the bucket dropped is FAILED and 410", async () => {
    const { videoId, row } = await startA();
    storage.uploads.delete(row.uploadId!);
    expect(await listVideoParts(ctxA, videoId, depsA())).toMatchObject({ ok: false, status: 410 });
    expect(row).toMatchObject({ status: "FAILED", uploadId: null });
  });

  it("a finished video says READY", async () => {
    const { videoId, row } = await startA();
    row.status = "READY";
    expect(await listVideoParts(ctxA, videoId, depsA())).toEqual({ ok: true, state: "READY" });
  });
});

describe("completeVideoUpload", () => {
  it("refuses while a part is missing or the wrong size, and names the parts", async () => {
    const { videoId, row } = await startA();
    storage.put(row.uploadId!, 1, PART);
    storage.put(row.uploadId!, 3, 999);
    expect(await completeVideoUpload(ctxA, videoId, depsA())).toMatchObject({ ok: false, status: 409, missing: [2, 3] });
    expect(row.status).toBe("UPLOADING");
  });

  it("completes from the server's own part list, sets READY and clears the upload id; twice is fine", async () => {
    const { videoId, row } = await startA();
    storage.put(row.uploadId!, 1, PART);
    storage.put(row.uploadId!, 2, PART);
    storage.put(row.uploadId!, 3, 1000);
    expect(await completeVideoUpload(ctxA, videoId, depsA())).toEqual({ ok: true, durationSec: 30 });
    expect(row).toMatchObject({ status: "READY", uploadId: null });
    expect(storage.objects.get(row.r2Key)).toEqual({ sizeBytes: SIZE, contentType: "video/mp4" });
    expect(await completeVideoUpload(ctxA, videoId, depsA())).toEqual({ ok: true, durationSec: 30 });
  });

  it("an earlier complete whose response was lost still ends READY", async () => {
    const { videoId, row } = await startA();
    for (const [n, s] of [[1, PART], [2, PART], [3, 1000]] as const) storage.put(row.uploadId!, n, s);
    await storage.completeMultipart(row.r2Key, row.uploadId!, [1, 2, 3].map((n) => ({ partNumber: n, etag: `"e${n}"` })));
    expect(await completeVideoUpload(ctxA, videoId, depsA())).toEqual({ ok: true, durationSec: 30 });
    expect(row.status).toBe("READY");
  });

  it("a stored object that doesn't match the video is FAILED", async () => {
    const { videoId, row } = await startA();
    for (const [n, s] of [[1, PART], [2, PART], [3, 1000]] as const) storage.put(row.uploadId!, n, s);
    storage.uploads.get(row.uploadId!)!.mimeType = "video/quicktime";
    expect(await completeVideoUpload(ctxA, videoId, depsA())).toMatchObject({ ok: false, status: 422 });
    expect(row.status).toBe("FAILED");
  });
});

describe("abortVideoUpload", () => {
  it("drops the stored parts and marks FAILED; twice is fine", async () => {
    const { videoId, row } = await startA();
    const uploadId = row.uploadId!;
    storage.put(uploadId, 1, PART);
    expect(await abortVideoUpload(ctxA, videoId, depsA())).toEqual({ ok: true });
    expect(storage.uploads.has(uploadId)).toBe(false);
    expect(row).toMatchObject({ status: "FAILED", uploadId: null });
    expect(await abortVideoUpload(ctxA, videoId, depsA())).toEqual({ ok: true });
  });

  it("won't cancel a finished video", async () => {
    const { videoId, row } = await startA();
    row.status = "READY";
    expect(await abortVideoUpload(ctxA, videoId, depsA())).toMatchObject({ ok: false, status: 409 });
    expect(row.status).toBe("READY");
  });
});

describe("workspace isolation", () => {
  it("workspace B can't sign, list, complete or abort A's upload, and A's video is untouched", async () => {
    const { videoId, row } = await startA();
    storage.put(row.uploadId!, 1, PART);
    const before = { ...row };
    const uploadsBefore = storage.uploads.size;

    expect(await signVideoParts(ctxB, videoId, { partNumbers: [1] }, depsB())).toMatchObject({ ok: false, status: 404 });
    expect(await listVideoParts(ctxB, videoId, depsB())).toMatchObject({ ok: false, status: 404 });
    expect(await completeVideoUpload(ctxB, videoId, depsB())).toMatchObject({ ok: false, status: 404 });
    expect(await abortVideoUpload(ctxB, videoId, depsB())).toMatchObject({ ok: false, status: 404 });

    expect(row).toEqual(before);
    expect(storage.uploads.size).toBe(uploadsBefore);
  });
});

describe("saveVideoThumbnail", () => {
  const jpeg = (n = 100) => {
    const b = new Uint8Array(n);
    b.set([0xff, 0xd8, 0xff, 0xe0]);
    return b;
  };

  it("stores a JPEG under the workspace and records its key, while the video uploads", async () => {
    const { row } = await startA();
    expect(await saveVideoThumbnail(ctxA, row.id, jpeg(), depsA())).toEqual({ ok: true });
    expect(storage.objects.get(`ws/ws_a/thumbs/${row.id}.jpg`)).toEqual({ sizeBytes: 100, contentType: "image/jpeg" });
    expect(row.thumbnailKey).toBe(`ws/ws_a/thumbs/${row.id}.jpg`);
  });

  it("refuses anything that isn't a JPEG, or is too big, before touching storage", async () => {
    const { row } = await startA();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]);
    expect(await saveVideoThumbnail(ctxA, row.id, png, depsA())).toMatchObject({ ok: false, status: 400 });
    expect(await saveVideoThumbnail(ctxA, row.id, jpeg(200 * 1024 + 1), depsA())).toMatchObject({ ok: false, status: 413 });
    expect(await saveVideoThumbnail(ctxA, row.id, new Uint8Array(), depsA())).toMatchObject({ ok: false, status: 413 });
    expect([...storage.objects.keys()].some((k) => k.includes("/thumbs/"))).toBe(false);
  });

  it("workspace isolation: B can't set a thumbnail on A's video", async () => {
    const { row } = await startA();
    expect(await saveVideoThumbnail(ctxB, row.id, jpeg(), depsB())).toMatchObject({ ok: false, status: 404 });
    expect(row.thumbnailKey).toBeUndefined();
    expect(storage.objects.size).toBe(0);
  });

  it("not for a failed or cancelled upload", async () => {
    const { row } = await startA();
    await abortVideoUpload(ctxA, row.id, depsA());
    expect(await saveVideoThumbnail(ctxA, row.id, jpeg(), depsA())).toMatchObject({ ok: false, status: 409 });
  });
});
