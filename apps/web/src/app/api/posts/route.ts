import { getApiContext, unauthorized } from "@/lib/context";
import { emailIsVerified, VERIFY_EMAIL_FIRST } from "@/lib/email-verified";
import { json, readJson, tooLarge } from "@/lib/http";
import { createPost, defaultPostDeps } from "@/lib/posts";

/** POST /api/posts: the composer's Publish button. The only place a publish job is enqueued. */
export async function POST(request: Request) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!(await emailIsVerified(ctx.userId))) return json({ error: VERIFY_EMAIL_FIRST }, 403);
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const r = await createPost(ctx, body.value, defaultPostDeps(ctx));
  return r.ok
    ? json({ postId: r.postId, targets: r.targets.map(({ id, status }) => ({ id, status })) }, r.created ? 201 : 200)
    : json({ error: r.error, errorType: r.errorType }, r.status);
}
