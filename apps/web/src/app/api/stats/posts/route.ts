import type { NextRequest } from "next/server";
import { statsPostsQuerySchema } from "@vywal/shared";
import { getApiContext, unauthorized } from "@/lib/context";
import { badRequest, json } from "@/lib/http";
import { listStatsPosts } from "@/lib/post-list";

/**
 * GET /api/stats/posts?q=&cursor=&removed=1: one page of the Stats picker, newest first, for the
 * signed-in workspace only (workspaceDb). `removed=1` includes posts removed from Vywal.
 */
export async function GET(request: NextRequest) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const parsed = statsPostsQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return badRequest(parsed.error);
  const { q, cursor, removed } = parsed.data;
  return json(await listStatsPosts(ctx, { q, cursor, includeRemoved: removed === "1" }));
}
