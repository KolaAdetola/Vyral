/**
 * Saved hashtag sets and recent hashtags for one workspace. Every function takes a client from
 * workspaceDb(ctx.workspaceId), so it can only see and change that workspace's rows (rule 1);
 * the workspace comes from the session, never from the request.
 */
import { HASHTAG_SETS_MAX, RECENT_HASHTAGS_MAX } from "@vywal/shared";
import type { WorkspaceDb } from "@vywal/db";

export type HashtagDb = Pick<WorkspaceDb, "hashtagSet" | "recentHashtag">;
export interface HashtagSetView {
  id: string;
  name: string;
  tags: string[];
}
export type StoreResult<T> = { ok: true; value: T } | { ok: false; status: 404 | 409; error: string };

const SET_FIELDS = { id: true, name: true, tags: true } as const;
const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";
const nameTaken = (name: string) => `You already have a set called "${name}". Pick another name.`;
const NOT_FOUND = "That hashtag set doesn't exist any more.";

/** The workspace's sets, oldest first, and its newest recent hashtags. */
export async function loadHashtags(db: HashtagDb): Promise<{ sets: HashtagSetView[]; recent: string[] }> {
  const [sets, recent] = await Promise.all([
    db.hashtagSet.findMany({ orderBy: { createdAt: "asc" }, select: SET_FIELDS }),
    db.recentHashtag.findMany({ orderBy: { usedAt: "desc" }, take: RECENT_HASHTAGS_MAX, select: { tag: true } }),
  ]);
  return { sets, recent: recent.map((r) => r.tag) };
}

export async function createHashtagSet(
  db: HashtagDb,
  workspaceId: string,
  input: { name: string; tags: string[] },
): Promise<StoreResult<HashtagSetView>> {
  if ((await db.hashtagSet.count()) >= HASHTAG_SETS_MAX) {
    return { ok: false, status: 409, error: `You can save up to ${HASHTAG_SETS_MAX} hashtag sets. Delete one to save another.` };
  }
  try {
    const set = await db.hashtagSet.create({ data: { workspaceId, name: input.name, tags: input.tags }, select: SET_FIELDS });
    return { ok: true, value: set };
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, status: 409, error: nameTaken(input.name) };
    throw e;
  }
}

export async function renameHashtagSet(db: HashtagDb, id: string, name: string): Promise<StoreResult<null>> {
  try {
    const { count } = await db.hashtagSet.updateMany({ where: { id }, data: { name } });
    return count ? { ok: true, value: null } : { ok: false, status: 404, error: NOT_FOUND };
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, status: 409, error: nameTaken(name) };
    throw e;
  }
}

export async function deleteHashtagSet(db: HashtagDb, id: string): Promise<StoreResult<null>> {
  const { count } = await db.hashtagSet.deleteMany({ where: { id } });
  return count ? { ok: true, value: null } : { ok: false, status: 404, error: NOT_FOUND };
}

/** Marks the tags of a published post as just used (first tag newest), then keeps only the newest ten. */
export async function recordRecentHashtags(db: HashtagDb, workspaceId: string, tags: string[], now = new Date()): Promise<string[]> {
  for (const [i, tag] of tags.entries()) {
    const tagKey = tag.toLowerCase();
    const usedAt = new Date(now.getTime() - i);
    await db.recentHashtag.upsert({
      where: { workspaceId_tagKey: { workspaceId, tagKey } },
      create: { workspaceId, tag, tagKey, usedAt },
      update: { tag, usedAt },
    });
  }
  const stale = await db.recentHashtag.findMany({ orderBy: { usedAt: "desc" }, skip: RECENT_HASHTAGS_MAX, select: { id: true } });
  if (stale.length) await db.recentHashtag.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
  return (await loadHashtags(db)).recent;
}
