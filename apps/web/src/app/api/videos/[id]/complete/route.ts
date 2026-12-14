import { videoUploadCompleteSchema } from "@vywal/shared";
import { getApiContext, hasRole, forbidden, unauthorized } from "@/lib/context";
import { badRequest, json } from "@/lib/http";
import { completeVideoUpload } from "@/lib/videos";

/** POST /api/videos/:id/complete: finish the upload and re-validate what landed in storage. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const parsed = videoUploadCompleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error);
  const { id } = await params;
  const r = await completeVideoUpload(ctx, id, parsed.data);
  return r.ok ? json({ videoId: id, status: "READY", durationSec: r.durationSec }) : json({ error: r.error }, r.status);
}
