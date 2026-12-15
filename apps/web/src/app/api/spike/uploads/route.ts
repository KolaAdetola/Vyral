/**
 * POST /api/spike/uploads: validate the file's metadata, create a Video row, start a multipart
 * upload and sign its single part, so the browser uploads straight to storage. Works with R2 or
 * the local mock driver (STORAGE_DRIVER).
 */
import { workspaceDb } from "@vywal/db";
import { spikeUploadSchema } from "@vywal/shared";
import { getStorage, videoKey } from "@vywal/shared/server";
import { readJson } from "@/lib/http";
import { badRequest, notFound, spikeActingUserId, spikeEnabled } from "@/lib/spike";

export async function POST(request: Request) {
  if (!spikeEnabled()) return notFound();

  const body = await readJson(request);
  if (body.tooLarge) return new Response(null, { status: 413 });
  const parsed = spikeUploadSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  const { workspaceId, mimeType, sizeBytes, durationSec } = parsed.data;

  const userId = await spikeActingUserId(workspaceId);
  if (!userId) return notFound();

  const db = workspaceDb(workspaceId);
  const video = await db.video.create({
    data: {
      workspaceId,
      uploadedBy: userId,
      r2Key: "pending",
      mimeType,
      sizeBytes: BigInt(sizeBytes),
      durationSec: Math.ceil(durationSec),
      status: "UPLOADING",
    },
  });
  const key = videoKey(workspaceId, video.id, mimeType);
  await db.video.update({ where: { id: video.id }, data: { r2Key: key } });

  // One part is enough for the spike (the last part of an upload may be any size).
  // The resumable multi-part upload UI comes in PHASES.md step 4.
  const storage = getStorage();
  const { uploadId } = await storage.createMultipart(key, mimeType);
  const partUrl = await storage.signPart(key, uploadId, 1);
  return Response.json({ videoId: video.id, uploadId, partUrl });
}
