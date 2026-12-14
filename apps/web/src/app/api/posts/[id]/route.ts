import type { NextRequest } from "next/server";
import { getApiContext, unauthorized } from "@/lib/context";
import { json, notFoundJson } from "@/lib/http";
import { getPostStatus } from "@/lib/posts";

/** GET /api/posts/:id: per-target status for the composer's polling. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  const post = await getPostStatus(ctx, id);
  return post ? json(post) : notFoundJson("Post not found");
}
