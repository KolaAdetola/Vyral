import { renameHashtagSetSchema } from "@vywal/shared";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { deleteHashtagSet, renameHashtagSet } from "@/lib/hashtag-store";
import { hashtagWriteContext } from "../../guard";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/hashtags/sets/:id: rename a set. */
export async function PATCH(request: Request, { params }: Params) {
  const g = await hashtagWriteContext();
  if (!g.ok) return g.response;
  const body = await readJson(request);
  if (body.tooLarge) return tooLarge();
  const parsed = renameHashtagSetSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  const r = await renameHashtagSet(g.db, (await params).id, parsed.data.name);
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
}

/** DELETE /api/hashtags/sets/:id: delete a set. */
export async function DELETE(_request: Request, { params }: Params) {
  const g = await hashtagWriteContext();
  if (!g.ok) return g.response;
  const r = await deleteHashtagSet(g.db, (await params).id);
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
}
