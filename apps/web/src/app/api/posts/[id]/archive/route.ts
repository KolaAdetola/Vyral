import type { NextRequest } from "next/server";
import { archivePostSchema } from "@vywal/shared";
import { getApiContext, unauthorized } from "@/lib/context";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { prismaArchiveStore, setPostArchived } from "@/lib/post-list";

/**
 * POST /api/posts/:id/archive { archived }: remove the post from Vywal, or restore it. Vywal only:
 * nothing is sent to YouTube or TikTok, and the video stays there.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const parsed = archivePostSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  const { id } = await params;
  const r = await setPostArchived(ctx, id, parsed.data.archived, prismaArchiveStore(ctx));
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
}
