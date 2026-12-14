import { getApiContext, hasRole, forbidden, unauthorized } from "@/lib/context";
import { json } from "@/lib/http";
import { abortVideoUpload, uploadResponse } from "@/lib/videos";

/** POST /api/videos/:id/abort: cancel the upload and drop its stored parts. Safe to call twice. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const { id } = await params;
  const { body, status } = uploadResponse(await abortVideoUpload(ctx, id));
  return json(body, status);
}
