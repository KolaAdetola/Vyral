import type { NextRequest } from "next/server";
import { getApiContext, unauthorized } from "@/lib/context";
import { json } from "@/lib/http";
import { defaultRefreshDeps, refreshPostStats } from "@/lib/post-list";

/** POST /api/posts/:id/metrics: check the numbers now (at most once per 15 minutes per account). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  const r = await refreshPostStats(ctx, id, defaultRefreshDeps(ctx));
  return r.ok ? json({ queued: r.queued }) : json({ error: r.error }, r.status);
}
