/**
 * Resumable video uploads for the signed-in workspace (CLAUDE.md rule 6). The browser sends the
 * bytes straight to storage in 8 MB parts; the server creates the multipart upload, signs parts,
 * lists what landed (for resume), and completes it after checking every part itself.
 *
 * The upload id lives on the Video row and never comes from the client. Every lookup goes through
 * workspaceDb, so another workspace's video id is simply "not found".
 */
import { workspaceDb, type VideoStatus } from "@vywal/db";
import { isJpeg, planParts, THUMBNAIL, UPLOAD, type VideoPartsSign, type VideoUploadStart } from "@vywal/shared";
import {
  getStorage,
  SIGNED_GET_TTL_SEC,
  StorageError,
  thumbnailKey,
  videoKey,
  type ObjectStorage,
} from "@vywal/shared/server";
import type { WorkspaceContext } from "./permissions";

export interface UploadVideoRow {
  id: string;
  r2Key: string;
  mimeType: string;
  sizeBytes: bigint | null;
  durationSec: number | null;
  status: VideoStatus;
  uploadId: string | null;
  thumbnailKey?: string | null;
}

/** The few Video queries uploads need, scoped to one workspace. Injected in tests. */
export interface VideoStore {
  create(data: { uploadedBy: string; fileName?: string; mimeType: string; sizeBytes: number; durationSec: number }): Promise<{ id: string }>;
  find(id: string): Promise<UploadVideoRow | null>;
  update(id: string, data: { r2Key?: string; uploadId?: string | null; status?: VideoStatus; thumbnailKey?: string }): Promise<void>;
}

export function prismaVideoStore(workspaceId: string): VideoStore {
  const db = workspaceDb(workspaceId);
  return {
    create: (data) =>
      db.video.create({
        data: {
          workspaceId,
          uploadedBy: data.uploadedBy,
          fileName: data.fileName,
          r2Key: "pending",
          mimeType: data.mimeType,
          sizeBytes: BigInt(data.sizeBytes),
          durationSec: Math.ceil(data.durationSec),
          status: "UPLOADING",
        },
        select: { id: true },
      }),
    find: (id) =>
      db.video.findUnique({
        where: { id },
        select: {
          id: true,
          r2Key: true,
          mimeType: true,
          sizeBytes: true,
          durationSec: true,
          status: true,
          uploadId: true,
          thumbnailKey: true,
        },
      }),
    update: async (id, data) => {
      await db.video.update({ where: { id }, data });
    },
  };
}

export interface UploadDeps {
  store: VideoStore;
  storage: ObjectStorage;
}

const defaultDeps = (ctx: WorkspaceContext): UploadDeps => ({
  store: prismaVideoStore(ctx.workspaceId),
  storage: getStorage(),
});

export type UploadFailure = { ok: false; status: number; error: string; missing?: number[] };
type Result<T> = ({ ok: true } & T) | UploadFailure;

const fail = (status: number, error: string, extra: { missing?: number[] } = {}): UploadFailure => ({
  ok: false,
  status,
  error,
  ...extra,
});
const NOT_FOUND = fail(404, "Video not found");
const NOT_OPEN = fail(409, "This upload is no longer open. Upload the video again.");
const EXPIRED = fail(410, "This upload expired. Start it again.");

const isNotFound = (e: unknown) => e instanceof StorageError && e.code === "NOT_FOUND";

function plan(video: UploadVideoRow) {
  return planParts(Number(video.sizeBytes ?? 0), UPLOAD.partSizeBytes);
}

/** The video, if it is an upload that can still take parts. */
async function openUpload(store: VideoStore, videoId: string): Promise<Result<{ video: UploadVideoRow & { uploadId: string } }>> {
  const video = await store.find(videoId);
  if (!video) return NOT_FOUND;
  if (video.status !== "UPLOADING" || !video.uploadId) return NOT_OPEN;
  return { ok: true, video: video as UploadVideoRow & { uploadId: string } };
}

export async function startVideoUpload(
  ctx: WorkspaceContext,
  input: VideoUploadStart,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<{ videoId: string; partSizeBytes: number; partCount: number }> {
  const { store, storage } = deps;
  const video = await store.create({
    uploadedBy: ctx.userId,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    durationSec: input.durationSec,
  });
  const key = videoKey(ctx.workspaceId, video.id, input.mimeType);
  try {
    const { uploadId } = await storage.createMultipart(key, input.mimeType);
    await store.update(video.id, { r2Key: key, uploadId });
  } catch (e) {
    await store.update(video.id, { status: "FAILED" }).catch(() => {});
    throw e;
  }
  const { partSize, count } = planParts(input.sizeBytes, UPLOAD.partSizeBytes);
  return { videoId: video.id, partSizeBytes: partSize, partCount: count };
}

/** Signed PUT URLs for a small batch of parts. */
export async function signVideoParts(
  ctx: WorkspaceContext,
  videoId: string,
  input: VideoPartsSign,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<Result<{ urls: { partNumber: number; url: string }[] }>> {
  const open = await openUpload(deps.store, videoId);
  if (!open.ok) return open;
  const { video } = open;
  const { count } = plan(video);
  const outside = input.partNumbers.find((n) => n > count);
  if (outside !== undefined) return fail(400, `Part ${outside} is outside this upload (it has ${count} parts).`);
  const urls = await Promise.all(
    input.partNumbers.map(async (partNumber) => ({
      partNumber,
      url: await deps.storage.signPart(video.r2Key, video.uploadId, partNumber),
    })),
  );
  return { ok: true, urls };
}

export type PartsState =
  | { state: "READY" }
  | { state: "UPLOADING"; partSizeBytes: number; partCount: number; uploaded: number[] };

/** What is already stored, so a resumed upload only sends the missing parts. */
export async function listVideoParts(
  ctx: WorkspaceContext,
  videoId: string,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<Result<PartsState>> {
  const video = await deps.store.find(videoId);
  if (!video) return NOT_FOUND;
  if (video.status === "READY") return { ok: true, state: "READY" };
  if (video.status !== "UPLOADING" || !video.uploadId) return EXPIRED;
  let stored;
  try {
    stored = await deps.storage.listParts(video.r2Key, video.uploadId);
  } catch (e) {
    if (!isNotFound(e)) throw e;
    // The bucket dropped the unfinished upload (R2 aborts old ones), so it can't be resumed.
    await deps.store.update(video.id, { status: "FAILED", uploadId: null });
    return EXPIRED;
  }
  const p = plan(video);
  // A part only counts if it has the size the plan expects; anything else is uploaded again.
  const uploaded = stored.filter((s) => s.partNumber <= p.count && s.sizeBytes === p.sizeOf(s.partNumber)).map((s) => s.partNumber);
  return { ok: true, state: "UPLOADING", partSizeBytes: p.partSize, partCount: p.count, uploaded };
}

/**
 * Finish the upload. The server lists the stored parts itself (never trusting the client), needs
 * every part at its planned size, completes, then checks the object's size and type.
 * Safe to call twice: a READY video returns ok.
 */
export async function completeVideoUpload(
  ctx: WorkspaceContext,
  videoId: string,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<Result<{ durationSec: number }>> {
  const { store, storage } = deps;
  const found = await store.find(videoId);
  if (!found) return NOT_FOUND;
  if (found.status === "READY") return { ok: true, durationSec: found.durationSec ?? 0 };
  const open = await openUpload(store, videoId);
  if (!open.ok) return open;
  const { video } = open;
  const p = plan(video);

  let stored;
  try {
    stored = await storage.listParts(video.r2Key, video.uploadId);
  } catch (e) {
    if (!isNotFound(e)) throw e;
    stored = null; // completed by an earlier request whose response was lost, or expired
  }

  if (stored) {
    const byNumber = new Map(stored.map((s) => [s.partNumber, s]));
    const missing: number[] = [];
    for (let n = 1; n <= p.count; n++) {
      if (byNumber.get(n)?.sizeBytes !== p.sizeOf(n)) missing.push(n);
    }
    if (missing.length) return fail(409, "Some parts haven't finished uploading.", { missing });
    try {
      await storage.completeMultipart(
        video.r2Key,
        video.uploadId,
        stored.filter((s) => s.partNumber <= p.count).map(({ partNumber, etag }) => ({ partNumber, etag })),
      );
    } catch {
      // A concurrent complete may have won; head() below says what actually landed.
    }
  }

  const object = await storage.head(video.r2Key);
  if (!object) {
    if (stored) return fail(409, "The upload couldn't be completed. Try again.");
    await store.update(video.id, { status: "FAILED", uploadId: null });
    return EXPIRED;
  }
  if (BigInt(object.sizeBytes) !== video.sizeBytes || object.contentType !== video.mimeType) {
    await store.update(video.id, { status: "FAILED", uploadId: null });
    return fail(422, "The uploaded file doesn't match what was expected. Upload it again.");
  }
  await store.update(video.id, { status: "READY", uploadId: null });
  return { ok: true, durationSec: video.durationSec ?? 0 };
}

/** Cancel an upload: drop the stored parts and mark the video FAILED. Safe to call twice. */
export async function abortVideoUpload(
  ctx: WorkspaceContext,
  videoId: string,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<Result<object>> {
  const video = await deps.store.find(videoId);
  if (!video) return NOT_FOUND;
  if (video.status === "READY") return fail(409, "This video has already finished uploading.");
  if (video.uploadId) {
    try {
      await deps.storage.abortMultipart(video.r2Key, video.uploadId);
    } catch (e) {
      if (!isNotFound(e)) throw e;
    }
  }
  if (video.status !== "FAILED" || video.uploadId) {
    await deps.store.update(video.id, { status: "FAILED", uploadId: null });
  }
  return { ok: true };
}

/** A short-lived signed URL for previewing the user's own video. */
export async function videoPreviewUrl(ctx: WorkspaceContext, videoId: string): Promise<string | null> {
  const video = await workspaceDb(ctx.workspaceId).video.findUnique({ where: { id: videoId } });
  if (!video || video.status !== "READY") return null;
  return getStorage().signGet(video.r2Key, SIGNED_GET_TTL_SEC);
}

/**
 * Store the thumbnail the browser captured. The bytes are checked here: a JPEG, no bigger than
 * THUMBNAIL.maxBytes. Allowed while the video uploads or once it's ready; a second one replaces the first.
 */
export async function saveVideoThumbnail(
  ctx: WorkspaceContext,
  videoId: string,
  bytes: Uint8Array,
  deps: UploadDeps = defaultDeps(ctx),
): Promise<Result<object>> {
  if (bytes.length === 0 || bytes.length > THUMBNAIL.maxBytes) return fail(413, "The thumbnail is too large.");
  if (!isJpeg(bytes)) return fail(400, "The thumbnail must be a JPEG image.");
  const video = await deps.store.find(videoId);
  if (!video) return NOT_FOUND;
  if (video.status === "FAILED") return NOT_OPEN;
  const key = thumbnailKey(ctx.workspaceId, video.id);
  await deps.storage.putObject(key, bytes, THUMBNAIL.mimeType);
  if (video.thumbnailKey !== key) await deps.store.update(video.id, { thumbnailKey: key });
  return { ok: true };
}

/** A short-lived signed URL for a video's thumbnail, or null when it has none. */
export async function videoThumbnailUrl(ctx: WorkspaceContext, videoId: string): Promise<string | null> {
  const video = await workspaceDb(ctx.workspaceId).video.findUnique({ where: { id: videoId }, select: { thumbnailKey: true } });
  if (!video?.thumbnailKey) return null;
  return getStorage().signGet(video.thumbnailKey, SIGNED_GET_TTL_SEC);
}

/** Turn a result into the route's JSON response body and status. */
export function uploadResponse<T extends object>(r: Result<T>, okStatus = 200): { body: object; status: number } {
  if (r.ok) {
    const body: Record<string, unknown> = { ...r };
    delete body.ok;
    return { body, status: okStatus };
  }
  return { body: { error: r.error, ...(r.missing ? { missing: r.missing } : {}) }, status: r.status };
}
