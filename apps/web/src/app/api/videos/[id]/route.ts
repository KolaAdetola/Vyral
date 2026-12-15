import { getApiContext, unauthorized } from "@/lib/context";
import { json } from "@/lib/http";
import { deleteVideo } from "@/lib/library";

/** DELETE /api/videos/:id: remove a video from the library (its file and thumbnail too). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  const r = await deleteVideo(ctx, id);
  return r.ok ? new Response(null, { status: 204 }) : json({ error: r.error }, r.status);
}
