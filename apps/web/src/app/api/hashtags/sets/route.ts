import { createHashtagSetSchema } from "@vywal/shared";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { createHashtagSet } from "@/lib/hashtag-store";
import { hashtagWriteContext } from "../guard";

/** POST /api/hashtags/sets: save the composer's current hashtags as a named set. */
export async function POST(request: Request) {
  const g = await hashtagWriteContext();
  if (!g.ok) return g.response;
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const parsed = createHashtagSetSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  const r = await createHashtagSet(g.db, g.ctx.workspaceId, parsed.data);
  return r.ok ? json({ set: r.value }, 201) : json({ error: r.error }, r.status);
}
