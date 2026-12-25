import { workspaceDb } from "@vywal/db";
import { getApiContext, hasRole, forbidden, unauthorized, type WorkspaceContext } from "@/lib/context";
import { json } from "@/lib/http";
import { allowUserAction, prismaRateLimitStore } from "@/lib/rate-limit";

/**
 * Shared checks for the hashtag routes: signed in, at least an editor of the current workspace,
 * and under the per-user write limit. Returns a scoped client, or the response to send instead.
 */
export async function hashtagWriteContext(): Promise<
  { ok: true; ctx: WorkspaceContext; db: ReturnType<typeof workspaceDb> } | { ok: false; response: Response }
> {
  const ctx = await getApiContext();
  if (!ctx) return { ok: false, response: unauthorized() };
  if (!hasRole(ctx, "EDITOR")) return { ok: false, response: forbidden() };
  if (!(await allowUserAction(prismaRateLimitStore, "hashtags", ctx.userId))) {
    return { ok: false, response: json({ error: "That's a lot of changes at once. Wait a few minutes and try again." }, 429) };
  }
  return { ok: true, ctx, db: workspaceDb(ctx.workspaceId) };
}
