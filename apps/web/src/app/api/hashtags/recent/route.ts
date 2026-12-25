import { recentHashtagsSchema } from "@vywal/shared";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { recordRecentHashtags } from "@/lib/hashtag-store";
import { hashtagWriteContext } from "../guard";

/** POST /api/hashtags/recent: after a post is published, remember its hashtags for the Recent row. */
export async function POST(request: Request) {
  const g = await hashtagWriteContext();
  if (!g.ok) return g.response;
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const parsed = recentHashtagsSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  return json({ recent: await recordRecentHashtags(g.db, g.ctx.workspaceId, parsed.data.tags) });
}
