import { THUMBNAIL } from "@vywal/shared";
import { forbidden, getApiContext, hasRole, unauthorized } from "@/lib/context";
import { json, notFoundJson, readLimited } from "@/lib/http";
import { saveVideoThumbnail, uploadResponse, videoThumbnailUrl } from "@/lib/videos";

/** POST /api/videos/:id/thumbnail: the JPEG frame the browser captured while uploading. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const bytes = await readLimited(request, THUMBNAIL.maxBytes);
  if (!bytes) return json({ error: "The thumbnail is too large." }, 413);
  const { id } = await params;
  const { body, status } = uploadResponse(await saveVideoThumbnail(ctx, id, bytes));
  return json(body, status);
}

/** GET /api/videos/:id/thumbnail: redirect to a short-lived signed URL (the bucket is private). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  const url = await videoThumbnailUrl(ctx, id);
  if (!url) return notFoundJson("No thumbnail");
  // The signed URL lasts 15 minutes; let the browser reuse the redirect for a few of them.
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, max-age=300" } });
}
