import type { NextRequest } from "next/server";
import { getApiContext, unauthorized } from "@/lib/context";
import { notFoundJson } from "@/lib/http";
import { videoPreviewUrl } from "@/lib/videos";

/** GET /api/videos/:id/preview: redirect to a short-lived signed URL (the bucket is private). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  const url = await videoPreviewUrl(ctx, id);
  if (!url) return notFoundJson("Video not found");
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store" } });
}
