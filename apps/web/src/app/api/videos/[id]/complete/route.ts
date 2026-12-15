import { videoUploadCompleteSchema } from "@vywal/shared";
import { getApiContext, hasRole, forbidden, unauthorized } from "@/lib/context";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { completeVideoUpload, uploadResponse } from "@/lib/videos";

/** POST /api/videos/:id/complete: the server checks every stored part, completes and re-validates. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  // No body needed; an empty or missing one is fine.
  const input = await readJson(request);
  if (input.tooLarge) return tooLarge();
  const parsed = videoUploadCompleteSchema.safeParse(input.value ?? {});
  if (!parsed.success) return badRequest(parsed.error);
  const { id } = await params;
  const r = await completeVideoUpload(ctx, id);
  const { body, status } = uploadResponse(r);
  return json(r.ok ? { videoId: id, status: "READY", ...body } : body, status);
}
