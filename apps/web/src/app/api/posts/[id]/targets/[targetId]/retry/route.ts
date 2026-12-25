import type { NextRequest } from "next/server";
import { getApiContext, unauthorized } from "@/lib/context";
import { emailIsVerified, VERIFY_EMAIL_FIRST } from "@/lib/email-verified";
import { json } from "@/lib/http";
import { enqueuePublish, prismaRetryStore, retryTarget } from "@/lib/post-list";

/** POST /api/posts/:id/targets/:targetId/retry: publish a failed account again. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string; targetId: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!(await emailIsVerified(ctx.userId))) return json({ error: VERIFY_EMAIL_FIRST }, 403);
  const { id, targetId } = await params;
  const r = await retryTarget(ctx, id, targetId, { store: prismaRetryStore(ctx), enqueue: enqueuePublish(ctx) });
  return r.ok ? json({ ok: true }) : json({ error: r.error, errorType: r.errorType }, r.status);
}
