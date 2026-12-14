import { getApiContext, unauthorized } from "@/lib/context";
import { json } from "@/lib/http";
import { createPost, defaultPostDeps } from "@/lib/posts";

/** POST /api/posts: the composer's Publish button. The only place a publish job is enqueued. */
export async function POST(request: Request) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const body = await request.json().catch(() => null);
  const r = await createPost(ctx, body, defaultPostDeps(ctx));
  return r.ok
    ? json({ postId: r.postId, targets: r.targets.map(({ id, status }) => ({ id, status })) }, r.created ? 201 : 200)
    : json({ error: r.error, errorType: r.errorType }, r.status);
}
