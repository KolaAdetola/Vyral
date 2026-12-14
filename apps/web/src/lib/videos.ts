/**
 * Video uploads for the signed-in workspace. The browser sends the bytes straight to storage
 * (CLAUDE.md rule 6); the server creates the upload, signs it, and re-validates what landed.
 */
import { workspaceDb } from "@vywal/db";
import { VIDEO_LIMITS, type VideoUploadStart } from "@vywal/shared";
import { getStorage, SIGNED_GET_TTL_SEC, videoKey } from "@vywal/shared/server";
import type { WorkspaceContext } from "./permissions";

export async function startVideoUpload(ctx: WorkspaceContext, input: VideoUploadStart) {
  const db = workspaceDb(ctx.workspaceId);
  const video = await db.video.create({
    data: {
      workspaceId: ctx.workspaceId,
      uploadedBy: ctx.userId,
      r2Key: "pending",
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.sizeBytes),
      durationSec: Math.ceil(input.durationSec),
      status: "UPLOADING",
    },
  });
  const key = videoKey(ctx.workspaceId, video.id, input.mimeType);
  await db.video.update({ where: { id: video.id }, data: { r2Key: key } });
  const storage = getStorage();
  const { uploadId } = await storage.createMultipart(key, input.mimeType);
  // One part for now (the last part of an upload may be any size); the resumable upload is step 4.
  const partUrl = await storage.signPart(key, uploadId, 1);
  return { videoId: video.id, uploadId, partUrl };
}

export type CompleteResult = { ok: true; durationSec: number } | { ok: false; status: number; error: string };

export async function completeVideoUpload(
  ctx: WorkspaceContext,
  videoId: string,
  input: { uploadId: string; parts: { partNumber: number; etag: string }[] },
): Promise<CompleteResult> {
  const db = workspaceDb(ctx.workspaceId);
  const video = await db.video.findUnique({ where: { id: videoId } });
  if (!video) return { ok: false, status: 404, error: "Video not found" };
  if (video.status === "READY") return { ok: true, durationSec: video.durationSec ?? 0 };
  if (video.status !== "UPLOADING") return { ok: false, status: 409, error: "This upload can't be completed. Upload the video again." };

  const storage = getStorage();
  let completeFailed = false;
  try {
    await storage.completeMultipart(video.r2Key, input.uploadId, input.parts);
  } catch {
    completeFailed = true; // an earlier request may have completed it; head() tells us
  }
  // Never trust the client's report: check what actually landed in storage.
  const stored = await storage.head(video.r2Key);
  if (!stored) {
    return { ok: false, status: 409, error: completeFailed ? "The upload couldn't be completed. Upload it again." : "The upload hasn't finished yet." };
  }
  const sizeOk = stored.sizeBytes > 0 && stored.sizeBytes <= VIDEO_LIMITS.maxSizeBytes && BigInt(stored.sizeBytes) === video.sizeBytes;
  if (!sizeOk || stored.contentType !== video.mimeType) {
    await db.video.update({ where: { id: video.id }, data: { status: "FAILED" } });
    return { ok: false, status: 422, error: "The uploaded file doesn't match what was expected. Upload it again." };
  }
  await db.video.update({ where: { id: video.id }, data: { status: "READY" } });
  return { ok: true, durationSec: video.durationSec ?? 0 };
}

/** A short-lived signed URL for previewing the user's own video. */
export async function videoPreviewUrl(ctx: WorkspaceContext, videoId: string): Promise<string | null> {
  const video = await workspaceDb(ctx.workspaceId).video.findUnique({ where: { id: videoId } });
  if (!video || video.status !== "READY") return null;
  return getStorage().signGet(video.r2Key, SIGNED_GET_TTL_SEC);
}
