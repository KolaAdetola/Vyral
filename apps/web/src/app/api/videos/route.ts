import { videoUploadStartSchema } from "@vywal/shared";
import { getApiContext, hasRole, forbidden, unauthorized } from "@/lib/context";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { startVideoUpload } from "@/lib/videos";

/** POST /api/videos: validate the file's metadata and open a multipart upload for it. */
export async function POST(request: Request) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const parsed = videoUploadStartSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  return json(await startVideoUpload(ctx, parsed.data), 201);
}
