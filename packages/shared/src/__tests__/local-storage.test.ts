import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStorage, type LocalStorage } from "../server/local-storage";

const APP = "http://localhost:3000";
const KEY = "ws/seed_ws_a/videos/v1.mp4";

let dir: string;
let clock: number;
let storage: LocalStorage;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "vywal-storage-"));
  clock = Date.UTC(2026, 11, 11, 12);
  storage = createLocalStorage({ dir, appUrl: APP, secret: "test-secret", now: () => clock });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Drive the dev-storage route the way a browser would. */
function call(url: string, init: RequestInit = {}) {
  const segments = new URL(url).pathname.replace("/api/dev-storage/", "").split("/");
  return storage.handleRequest(new Request(url, init), segments);
}

async function putPart(uploadId: string, partNumber: number, bytes: Uint8Array) {
  const res = await call(await storage.signPart(KEY, uploadId, partNumber), {
    method: "PUT",
    body: bytes,
    duplex: "half",
  } as RequestInit);
  expect(res.status).toBe(200);
  return res.headers.get("etag")!;
}

const sha = (b: Uint8Array) => `"${createHash("sha256").update(b).digest("hex")}"`;

describe("local storage multipart", () => {
  it("joins parts in part order even when uploaded and listed out of order", async () => {
    const parts = [new Uint8Array([1, 1, 1]), new Uint8Array([2, 2]), new Uint8Array([3])];
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");

    const etag3 = await putPart(uploadId, 3, parts[2]!);
    const etag1 = await putPart(uploadId, 1, parts[0]!);
    const etag2 = await putPart(uploadId, 2, parts[1]!);
    expect([etag1, etag2, etag3]).toEqual(parts.map(sha));

    await storage.completeMultipart(KEY, uploadId, [
      { partNumber: 2, etag: etag2 },
      { partNumber: 3, etag: etag3 },
      { partNumber: 1, etag: etag1 },
    ]);

    expect(await storage.head(KEY)).toEqual({ sizeBytes: 6, contentType: "video/mp4" });
    const res = await call(await storage.signGet(KEY));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("video/mp4");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 1, 1, 2, 2, 3]);
    // The upload folder is cleaned up once complete.
    expect(await readdir(join(dir, "uploads"))).toEqual([]);
  });

  it("rejects a wrong ETag and a missing part", async () => {
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    await putPart(uploadId, 1, new Uint8Array([9]));
    await expect(
      storage.completeMultipart(KEY, uploadId, [{ partNumber: 1, etag: '"deadbeef"' }]),
    ).rejects.toThrow(/does not match/);
    await expect(
      storage.completeMultipart(KEY, uploadId, [{ partNumber: 2, etag: '"x"' }]),
    ).rejects.toThrow(/not uploaded/);
  });

  it("abort removes the upload and its parts", async () => {
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    await putPart(uploadId, 1, new Uint8Array([1, 2]));
    expect(existsSync(join(dir, "uploads", uploadId))).toBe(true);
    await storage.abortMultipart(KEY, uploadId);
    expect(existsSync(join(dir, "uploads", uploadId))).toBe(false);
    expect(await storage.head(KEY)).toBeNull();
  });

  it("lists the stored parts with their sizes and ETags, for resume and complete", async () => {
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    expect(await storage.listParts(KEY, uploadId)).toEqual([]);
    const etag3 = await putPart(uploadId, 3, new Uint8Array([3]));
    const etag1 = await putPart(uploadId, 1, new Uint8Array([1, 1, 1]));
    expect(await storage.listParts(KEY, uploadId)).toEqual([
      { partNumber: 1, etag: etag1, sizeBytes: 3 },
      { partNumber: 3, etag: etag3, sizeBytes: 1 },
    ]);
    // The listed ETags complete the upload as they are.
    await putPart(uploadId, 2, new Uint8Array([2, 2]));
    await storage.completeMultipart(KEY, uploadId, await storage.listParts(KEY, uploadId));
    expect(await storage.head(KEY)).toEqual({ sizeBytes: 6, contentType: "video/mp4" });
  });

  it("listParts says NOT_FOUND once the upload is gone", async () => {
    await expect(storage.listParts(KEY, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    await putPart(uploadId, 1, new Uint8Array([1]));
    await storage.abortMultipart(KEY, uploadId);
    await expect(storage.listParts(KEY, uploadId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const other = await storage.createMultipart(KEY, "video/mp4");
    await expect(storage.listParts("ws/other/videos/x.mp4", other.uploadId)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("refuses an oversized part", async () => {
    const small = createLocalStorage({ dir, appUrl: APP, secret: "s", maxPartBytes: 4, now: () => clock });
    const { uploadId } = await small.createMultipart(KEY, "video/mp4");
    const url = await small.signPart(KEY, uploadId, 1);
    const segments = new URL(url).pathname.replace("/api/dev-storage/", "").split("/");
    const res = await small.handleRequest(
      new Request(url, { method: "PUT", body: new Uint8Array(5), duplex: "half" } as RequestInit),
      segments,
    );
    expect(res.status).toBe(413);
  });
});

describe("local storage signed URLs", () => {
  it("rejects an expired token", async () => {
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    const url = await storage.signPart(KEY, uploadId, 1);
    clock += 16 * 60 * 1000; // past the 15-minute part TTL
    const res = await call(url, { method: "PUT", body: new Uint8Array([1]), duplex: "half" } as RequestInit);
    expect(res.status).toBe(403);
  });

  it("rejects a tampered signature, path or method", async () => {
    const { uploadId } = await storage.createMultipart(KEY, "video/mp4");
    const url = new URL(await storage.signPart(KEY, uploadId, 1));
    const put = { method: "PUT", body: new Uint8Array([1]), duplex: "half" } as RequestInit;

    const badSig = new URL(url);
    const sig = url.searchParams.get("sig")!;
    badSig.searchParams.set("sig", `${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`);
    expect((await call(badSig.toString(), put)).status).toBe(403);

    const otherPart = new URL(url);
    otherPart.pathname = otherPart.pathname.replace(/\/1$/, "/2");
    expect((await call(otherPart.toString(), put)).status).toBe(403);

    const laterExp = new URL(url);
    laterExp.searchParams.set("exp", String(Number(url.searchParams.get("exp")) + 3600));
    expect((await call(laterExp.toString(), put)).status).toBe(403);

    // A signed PUT URL can't be used to read.
    expect((await call(url.toString())).status).toBe(403);
  });

  it("refuses keys that would escape the storage folder", async () => {
    await expect(storage.createMultipart("../outside.mp4", "video/mp4")).rejects.toThrow(/Invalid object key/);
    await expect(storage.signGet("ws/../../etc/passwd")).rejects.toThrow(/Invalid object key/);
    await expect(storage.signPart(KEY, "../x", 1)).rejects.toThrow(/Invalid upload id/);
  });
});

describe("local storage guard", () => {
  it("refuses to run in production", () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(() => createLocalStorage({ dir, appUrl: APP, secret: "s" })).toThrow(/production/);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it("needs a signing secret", () => {
    expect(() => createLocalStorage({ dir, appUrl: APP, secret: "" })).toThrow(/STORAGE_SIGNING_SECRET/);
  });
});

describe("putObject (thumbnails)", () => {
  it("stores small objects with their type, readable and deletable like any object", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    await storage.putObject("ws/a/thumbs/v1.jpg", jpeg, "image/jpeg");
    expect(await storage.head("ws/a/thumbs/v1.jpg")).toEqual({ sizeBytes: 7, contentType: "image/jpeg" });
    await storage.delete("ws/a/thumbs/v1.jpg");
    expect(await storage.head("ws/a/thumbs/v1.jpg")).toBeNull();
  });

  it("refuses keys that escape the storage folder", async () => {
    await expect(storage.putObject("../outside.jpg", new Uint8Array([1]), "image/jpeg")).rejects.toThrow("Invalid");
  });
});
