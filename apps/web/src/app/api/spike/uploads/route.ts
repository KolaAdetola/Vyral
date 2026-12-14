/**
 * POST /api/spike/uploads: validate the file's metadata, create a Video row, and return a
 * presigned PUT URL so the browser uploads straight to R2. The server never sees the bytes.
 */
import { workspaceDb } from "@vywal/db";
import { spikeUploadSchema } from "@vywal/shared";
import { presignPut, videoKey } from "@vywal/shared/server";
import { badRequest, notFound, spikeActingUserId, spikeEnabled } from "@/lib/spike";

export async function POST(request: Request) {
  if (!spikeEnabled()) return notFound();

  const parsed = spikeUploadSchema.safeParse(await request.json().catch(() => null));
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

  const uploadUrl = await presignPut(key, mimeType, sizeBytes);
  return Response.json({ videoId: video.id, uploadUrl });
}
