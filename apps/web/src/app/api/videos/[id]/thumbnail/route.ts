import { THUMBNAIL } from "@vywal/shared";
import { forbidden, getApiContext, hasRole, unauthorized } from "@/lib/context";
import { json, notFoundJson } from "@/lib/http";
import { saveVideoThumbnail, uploadResponse, videoThumbnailUrl } from "@/lib/videos";

/** Reads at most `max` bytes; null if the body is bigger, so a huge upload is cut off early. */
async function readLimited(request: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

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
