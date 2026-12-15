/**
 * Local-disk storage driver for no-cost mock mode (docs/NO_COST_MODE.md). DEV ONLY: refuses to
 * run in production.
 *
 * Mirrors R2's multipart flow so the real browser upload code runs unchanged:
 *   uploads/<uploadId>/meta.json        key + content type of the pending upload
 *   uploads/<uploadId>/<part>           one file per part (+ <part>.sha256)
 *   objects/<key>                       the completed object, parts joined in part order
 *   meta/<key>.json                     the object's content type
 *
 * "Signed" URLs point at the dev-only web route /api/dev-storage/... and carry an HMAC token with
 * an expiry (STORAGE_SIGNING_SECRET). Part ETags are the SHA-256 of the part, quoted like S3's.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import { UPLOAD, VIDEO_LIMITS } from "../limits";
import { isProduction } from "./drivers";
import {
  SIGNED_GET_TTL_SEC,
  SIGNED_PART_TTL_SEC,
  StorageError,
  type CompletedPart,
  type ObjectStorage,
} from "./object-storage";

export const DEV_STORAGE_ROUTE = "/api/dev-storage";

export interface LocalStorageConfig {
  /** Absolute directory that holds uploads/, objects/ and meta/. */
  dir: string;
  /** Origin the signed URLs point at, e.g. http://localhost:3000. */
  appUrl: string;
  /** HMAC secret for the signed URLs. */
  secret: string;
  /** Milliseconds since the epoch. Injected by tests. */
  now?: () => number;
  /** Largest single part accepted. The spike sends a whole video as one part. */
  maxPartBytes?: number;
}

export interface LocalStorage extends ObjectStorage {
  readonly driver: "local";
  /** Handle a request to /api/dev-storage/<segments>. The web route is a thin wrapper around this. */
  handleRequest(request: Request, segments: string[]): Promise<Response>;
}

const KEY_RE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertKey(key: string) {
  if (!KEY_RE.test(key) || key.split("/").some((s) => s === "." || s === "..")) {
    throw new StorageError("INVALID", "Invalid object key");
  }
}
function assertUploadId(uploadId: string) {
  if (!UUID_RE.test(uploadId)) throw new StorageError("INVALID", "Invalid upload id");
}
function assertPartNumber(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > UPLOAD.maxParts) {
    throw new StorageError("INVALID", "Invalid part number");
  }
}
const normalizeEtag = (etag: string) => etag.replace(/^W\//, "").replace(/"/g, "").toLowerCase();

async function exists(path: string) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export function createLocalStorage(config: LocalStorageConfig): LocalStorage {
  if (isProduction()) {
    throw new Error("STORAGE_DRIVER=local is for development only and refuses to run in production");
  }
  if (!config.secret) throw new Error("STORAGE_SIGNING_SECRET is not set (needed for STORAGE_DRIVER=local)");

  const root = resolve(config.dir);
  const now = config.now ?? Date.now;
  const maxPartBytes = config.maxPartBytes ?? VIDEO_LIMITS.maxSizeBytes;
  const appUrl = config.appUrl.replace(/\/+$/, "");

  /** Join under a base folder and refuse anything that would escape it. */
  function inside(base: string, ...parts: string[]) {
    const baseDir = join(root, base);
    const full = resolve(baseDir, ...parts);
    if (!full.startsWith(baseDir + sep)) throw new StorageError("INVALID", "Invalid path");
    return full;
  }
  const uploadDir = (uploadId: string) => (assertUploadId(uploadId), inside("uploads", uploadId));
  const objectPath = (key: string) => (assertKey(key), inside("objects", key));
  const metaPath = (key: string) => (assertKey(key), inside("meta", `${key}.json`));

  async function readUploadMeta(uploadId: string): Promise<{ key: string; mimeType: string }> {
    try {
      return JSON.parse(await readFile(join(uploadDir(uploadId), "meta.json"), "utf8"));
    } catch (e) {
      if (e instanceof StorageError) throw e;
      throw new StorageError("NOT_FOUND", "Upload not found");
    }
  }

  // ── Signed URLs ──
  function sign(method: string, path: string, exp: number) {
    return createHmac("sha256", config.secret).update(`${method}\n${path}\n${exp}`).digest("base64url");
  }
  function signedUrl(method: "GET" | "PUT", path: string, ttlSec: number) {
    const exp = Math.floor(now() / 1000) + ttlSec;
    return `${appUrl}${DEV_STORAGE_ROUTE}${path}?exp=${exp}&sig=${sign(method, path, exp)}`;
  }
  function verifyToken(method: string, path: string, exp: string | null, sig: string | null) {
    if (!exp || !sig || !/^\d+$/.test(exp)) return false;
    if (Number(exp) < Math.floor(now() / 1000)) return false;
    const expected = Buffer.from(sign(method, path, Number(exp)));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  // ── Route helpers ──
  async function writePart(uploadId: string, partNumber: number, body: ReadableStream<Uint8Array> | null) {
    assertPartNumber(partNumber);
    await readUploadMeta(uploadId);
    if (!body) throw new StorageError("INVALID", "Empty part");
    const dir = uploadDir(uploadId);
    const final = join(dir, String(partNumber));
    const tmp = `${final}.${randomUUID()}.tmp`;
    const hash = createHash("sha256");
    let bytes = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (bytes > maxPartBytes) return cb(new StorageError("TOO_LARGE", "Part is too large"));
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as NodeWebStream<Uint8Array>), meter, createWriteStream(tmp));
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
    const digest = hash.digest("hex");
    await rename(tmp, final);
    await writeFile(`${final}.sha256`, digest);
    return `"${digest}"`;
  }

  async function openObject(key: string) {
    const info = await storage.head(key);
    if (!info) throw new StorageError("NOT_FOUND", "Object not found");
    return { ...info, stream: await storage.getStream(key) };
  }

  const STATUS: Record<StorageError["code"], number> = {
    NOT_FOUND: 404,
    INVALID: 400,
    FORBIDDEN: 403,
    TOO_LARGE: 413,
  };

  const storage: LocalStorage = {
    driver: "local",

    async createMultipart(key, mimeType) {
      assertKey(key);
      const uploadId = randomUUID();
      const dir = uploadDir(uploadId);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "meta.json"), JSON.stringify({ key, mimeType, createdAt: now() }));
      return { uploadId };
    },

    async signPart(key, uploadId, partNumber) {
      assertKey(key);
      assertUploadId(uploadId);
      assertPartNumber(partNumber);
      return signedUrl("PUT", `/parts/${uploadId}/${partNumber}`, SIGNED_PART_TTL_SEC);
    },

    async listParts(key, uploadId) {
      const meta = await readUploadMeta(uploadId);
      if (meta.key !== key) throw new StorageError("INVALID", "Upload belongs to a different key");
      const dir = uploadDir(uploadId);
      const parts = [];
      // A part counts once its .sha256 is written, which happens after the part file is in place.
      for (const name of await readdir(dir)) {
        const m = /^(\d+)\.sha256$/.exec(name);
        if (!m) continue;
        const partNumber = Number(m[1]);
        const [digest, info] = await Promise.all([readFile(join(dir, name), "utf8"), stat(join(dir, m[1]!))]);
        parts.push({ partNumber, etag: `"${digest}"`, sizeBytes: info.size });
      }
      return parts.sort((a, b) => a.partNumber - b.partNumber);
    },

    async completeMultipart(key, uploadId, parts: CompletedPart[]) {
      const meta = await readUploadMeta(uploadId);
      if (meta.key !== key) throw new StorageError("INVALID", "Upload belongs to a different key");
      if (parts.length === 0) throw new StorageError("INVALID", "No parts to complete");
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const dir = uploadDir(uploadId);
      for (const [i, part] of sorted.entries()) {
        assertPartNumber(part.partNumber);
        if (i > 0 && sorted[i - 1]!.partNumber === part.partNumber) {
          throw new StorageError("INVALID", `Part ${part.partNumber} is listed twice`);
        }
        const stored = await readFile(join(dir, `${part.partNumber}.sha256`), "utf8").catch(() => null);
        if (stored === null) throw new StorageError("INVALID", `Part ${part.partNumber} was not uploaded`);
        if (stored !== normalizeEtag(part.etag)) {
          throw new StorageError("INVALID", `Part ${part.partNumber} does not match its ETag`);
        }
      }

      const target = objectPath(key);
      await mkdir(dirname(target), { recursive: true });
      const tmp = `${target}.${uploadId}.tmp`;
      const out = createWriteStream(tmp);
      try {
        for (const part of sorted) {
          await pipeline(createReadStream(join(dir, String(part.partNumber))), out, { end: false });
        }
        out.end();
        await finished(out);
      } catch (e) {
        out.destroy();
        await rm(tmp, { force: true });
        throw e;
      }
      await rename(tmp, target);
      const metaFile = metaPath(key);
      await mkdir(dirname(metaFile), { recursive: true });
      await writeFile(metaFile, JSON.stringify({ contentType: meta.mimeType }));
      await rm(dir, { recursive: true, force: true });
    },

    async abortMultipart(key, uploadId) {
      const dir = uploadDir(uploadId);
      if (!(await exists(dir))) return;
      const meta = await readUploadMeta(uploadId);
      if (meta.key !== key) throw new StorageError("INVALID", "Upload belongs to a different key");
      await rm(dir, { recursive: true, force: true });
    },

    async signGet(key, ttlSec = SIGNED_GET_TTL_SEC) {
      assertKey(key);
      return signedUrl("GET", `/objects/${key}`, ttlSec);
    },

    async getStream(key) {
      const path = objectPath(key);
      if (!(await exists(path))) throw new StorageError("NOT_FOUND", "Object not found");
      return Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>;
    },

    async head(key) {
      try {
        const s = await stat(objectPath(key));
        const meta = await readFile(metaPath(key), "utf8").then(JSON.parse).catch(() => ({}));
        return { sizeBytes: s.size, contentType: meta.contentType };
      } catch (e) {
        if (e instanceof StorageError) throw e;
        return null;
      }
    },

    async delete(key) {
      await rm(objectPath(key), { force: true });
      await rm(metaPath(key), { force: true });
    },

    async putObject(key, body, contentType) {
      const target = objectPath(key);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, body);
      const metaFile = metaPath(key);
      await mkdir(dirname(metaFile), { recursive: true });
      await writeFile(metaFile, JSON.stringify({ contentType }));
    },

    async handleRequest(request, segments) {
      const url = new URL(request.url);
      const path = `/${segments.join("/")}`;
      if (!verifyToken(request.method, path, url.searchParams.get("exp"), url.searchParams.get("sig"))) {
        return new Response("Invalid or expired link", { status: 403 });
      }
      try {
        const [kind, ...rest] = segments;
        if (request.method === "PUT" && kind === "parts" && rest.length === 2) {
          const etag = await writePart(rest[0]!, Number(rest[1]), request.body);
          return new Response(null, { status: 200, headers: { ETag: etag } });
        }
        if (request.method === "GET" && kind === "objects" && rest.length > 0) {
          const obj = await openObject(rest.join("/"));
          return new Response(obj.stream, {
            headers: {
              "Content-Type": obj.contentType ?? "application/octet-stream",
              "Content-Length": String(obj.sizeBytes),
            },
          });
        }
        return new Response(null, { status: 404 });
      } catch (e) {
        if (e instanceof StorageError) return new Response(e.message, { status: STATUS[e.code] });
        throw e;
      }
    },
  };
  return storage;
}

/**
 * Walk up to the monorepo root so web and worker share one folder whatever their cwd.
 * The turbopackIgnore hints stop Next from tracing the whole repo into the server bundle for
 * these dev-only, dynamic paths.
 */
export function findRepoRoot(start = process.cwd()): string {
  let dir = resolve(/*turbopackIgnore: true*/ start);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(/*turbopackIgnore: true*/ start);
    dir = parent;
  }
}

export function createLocalStorageFromEnv(): LocalStorage {
  return createLocalStorage({
    dir: resolve(/*turbopackIgnore: true*/ findRepoRoot(), process.env.LOCAL_STORAGE_DIR || ".data"),
    appUrl: process.env.APP_URL || "http://localhost:3000",
    secret: process.env.STORAGE_SIGNING_SECRET ?? "",
  });
}
