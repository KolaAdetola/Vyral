/**
 * Posts and Stats data for the web app. Every query goes through workspaceDb(ctx.workspaceId), so
 * a post, target or metric from another workspace is simply "not found" (CLAUDE.md rule 1).
 * Retry and Refresh take their store and queue as dependencies so the rules are unit-tested.
 */
import { createHash } from "node:crypto";
import { workspaceDb } from "@vywal/db";
import {
  METRICS_JOB_OPTIONS,
  PUBLISH_JOB_OPTIONS,
  QUEUES,
  STATS_POSTS_PAGE,
  metricsJobKey,
  type MetricsJobData,
  type PublishJobData,
} from "@vywal/shared";
import { hasRole, type WorkspaceContext } from "./permissions";
import { getQueue } from "./queue";
import { prismaRateLimitStore, type RateLimitStore } from "./rate-limit";
import { livePlatforms, postTitle, statsPostStatus, type Snapshot, type StatsPlatform, type StatsPostTone } from "./stats-view";

const TARGET_SELECT = {
  id: true,
  status: true,
  platformStatus: true,
  errorType: true,
  errorMessage: true,
  externalPostId: true,
  externalPostUrl: true,
  attempts: true,
  publishedAt: true,
  captionOverride: true,
  titleOverride: true,
  socialAccount: { select: { id: true, platform: true, displayName: true, avatarUrl: true, status: true } },
} as const;

/** The workspace's newest posts with each account's status. Posts removed from Vywal are left out. */
export async function listPosts(ctx: WorkspaceContext, take = 50) {
  return workspaceDb(ctx.workspaceId).post.findMany({
    where: { archivedAt: null },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, createdAt: true, sharedTitle: true, sharedCaption: true, targets: { select: TARGET_SELECT, orderBy: { createdAt: "asc" } } },
  });
}

/** One post with its targets and each target's latest snapshot. Null if not in this workspace. */
export async function getPostDetail(ctx: WorkspaceContext, postId: string) {
  return workspaceDb(ctx.workspaceId).post.findFirst({
    where: { id: postId },
    select: {
      id: true,
      createdAt: true,
      sharedTitle: true,
      sharedCaption: true,
      targets: {
        orderBy: { createdAt: "asc" },
        select: { ...TARGET_SELECT, metrics: { orderBy: { fetchedAt: "desc" }, take: 1, select: { views: true } } },
      },
    },
  });
}

/* ───────────── Stats picker ───────────── */

const STATS_ROW_SELECT = {
  id: true,
  createdAt: true,
  sharedTitle: true,
  sharedCaption: true,
  archivedAt: true,
  targets: {
    orderBy: { createdAt: "asc" },
    select: { status: true, removedOnPlatformAt: true, socialAccount: { select: { platform: true } } },
  },
} as const;

/** One post as the picker shows it. Plain JSON, so the server page and the API send the same shape. */
export interface StatsPostRow {
  id: string;
  title: string;
  createdAt: string;
  platforms: StatsPlatform[];
  status: { label: string; tone: StatsPostTone };
  archived: boolean;
}

type StatsRowRecord = {
  id: string;
  createdAt: Date;
  sharedTitle: string | null;
  sharedCaption: string | null;
  archivedAt: Date | null;
  targets: { status: string; removedOnPlatformAt: Date | null; socialAccount: { platform: StatsPlatform } }[];
};

export function toStatsRow(p: StatsRowRecord): StatsPostRow {
  const view = { archivedAt: p.archivedAt, targets: p.targets.map((t) => ({ ...t, platform: t.socialAccount.platform })) };
  return {
    id: p.id,
    title: postTitle(p.sharedTitle, p.sharedCaption),
    createdAt: p.createdAt.toISOString(),
    platforms: livePlatforms(view),
    status: statsPostStatus(view),
    archived: Boolean(p.archivedAt),
  };
}

/** Posts the picker can show: something went live, and (unless asked) not removed from Vywal. */
export function statsPostsWhere(opts: { q?: string; includeRemoved?: boolean }) {
  const and: object[] = [{ targets: { some: { status: "PUBLISHED" } } }];
  if (!opts.includeRemoved) and.push({ archivedAt: null });
  const q = opts.q?.trim();
  if (q) {
    // The picker names a post by its title, else its caption's first line: search both.
    and.push({
      OR: [{ sharedTitle: { contains: q, mode: "insensitive" } }, { sharedCaption: { contains: q, mode: "insensitive" } }],
    });
  }
  return { AND: and };
}

/**
 * One page of the picker, newest first. Keyset paging after `cursor` (a post id): the cursor post is
 * looked up through workspaceDb too, so a cursor from another workspace just starts from the top.
 */
export async function listStatsPosts(
  ctx: WorkspaceContext,
  opts: { q?: string; cursor?: string; includeRemoved?: boolean },
  take = STATS_POSTS_PAGE,
): Promise<{ items: StatsPostRow[]; nextCursor: string | null }> {
  const db = workspaceDb(ctx.workspaceId);
  const where = statsPostsWhere(opts);
  if (opts.cursor) {
    const after = await db.post.findFirst({ where: { id: opts.cursor }, select: { id: true, createdAt: true } });
    if (after) {
      where.AND.push({ OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] });
    }
  }
  const rows = await db.post.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    select: STATS_ROW_SELECT,
  });
  const page = rows.slice(0, take);
  return { items: page.map(toStatsRow), nextCursor: rows.length > take ? page.at(-1)!.id : null };
}

/** The post Stats opens on: the newest one that has numbers, else the newest that went live. */
export async function defaultStatsPostId(ctx: WorkspaceContext): Promise<string | null> {
  const db = workspaceDb(ctx.workspaceId);
  const withStats = await db.post.findFirst({
    where: {
      archivedAt: null,
      targets: { some: { status: "PUBLISHED", archivedAt: null, removedOnPlatformAt: null, metrics: { some: {} } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (withStats) return withStats.id;
  const newest = await db.post.findFirst({ where: statsPostsWhere({}), orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
  return newest?.id ?? null;
}

/** The chosen post's picker row, removed ones included (so a link to one still opens). Null if not here. */
export async function getStatsPostRow(ctx: WorkspaceContext, postId: string): Promise<StatsPostRow | null> {
  const p = await workspaceDb(ctx.workspaceId).post.findFirst({
    where: { id: postId, ...statsPostsWhere({ includeRemoved: true }) },
    select: STATS_ROW_SELECT,
  });
  return p ? toStatsRow(p) : null;
}

/** The published targets of one post with their snapshots, oldest first. */
export async function getPostStats(ctx: WorkspaceContext, postId: string) {
  const targets = await workspaceDb(ctx.workspaceId).postTarget.findMany({
    where: { postId, status: "PUBLISHED" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      externalPostId: true,
      externalPostUrl: true,
      publishedAt: true,
      removedOnPlatformAt: true,
      statsCheckedAt: true,
      socialAccount: { select: { platform: true, displayName: true, avatarUrl: true } },
      // The most recent 60 snapshots: a whole schedule fits many times over.
      metrics: {
        orderBy: { fetchedAt: "desc" },
        take: 60,
        select: { fetchedAt: true, views: true, likes: true, comments: true, shares: true },
      },
    },
  });
  return targets.map((t) => ({ ...t, metrics: [...t.metrics].reverse() as Snapshot[] }));
}

/* ───────────── Retry ───────────── */

export interface RetryStore {
  findTarget(postId: string, targetId: string): Promise<{ id: string; status: string; idempotencyKey: string; accountStatus: string; platform: string } | null>;
  /** Back to QUEUED only if it is still FAILED; returns how many rows changed. */
  requeue(targetId: string): Promise<number>;
}

export type ActionResult = { ok: true } | { ok: false; status: number; error: string; errorType?: string };

const PLATFORM_NAME: Record<string, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok", INSTAGRAM: "Instagram" };

export async function retryTarget(
  ctx: WorkspaceContext,
  postId: string,
  targetId: string,
  deps: { store: RetryStore; enqueue(t: { id: string; idempotencyKey: string }): Promise<void> },
): Promise<ActionResult> {
  if (!hasRole(ctx, "EDITOR")) return { ok: false, status: 403, error: "You don't have permission to publish in this workspace." };
  const t = await deps.store.findTarget(postId, targetId);
  if (!t) return { ok: false, status: 404, error: "That post isn't in this workspace." };
  if (t.status !== "FAILED") return { ok: false, status: 409, error: "Only a failed post can be retried." };
  if (t.accountStatus !== "ACTIVE") {
    return { ok: false, status: 409, error: `Reconnect this ${PLATFORM_NAME[t.platform] ?? t.platform} account first.`, errorType: "AUTH_EXPIRED" };
  }
  // Atomic: two Retry taps can't both requeue it. The idempotency key stays, so a retry can never
  // post twice (the publish job skips or resumes a target the platform already has).
  if ((await deps.store.requeue(t.id)) !== 1) return { ok: false, status: 409, error: "This post is already being retried." };
  await deps.enqueue(t);
  return { ok: true };
}

export function prismaRetryStore(ctx: WorkspaceContext): RetryStore {
  const db = workspaceDb(ctx.workspaceId);
  return {
    async findTarget(postId, targetId) {
      const t = await db.postTarget.findFirst({
        where: { id: targetId, postId },
        select: { id: true, status: true, idempotencyKey: true, socialAccount: { select: { status: true, platform: true } } },
      });
      return t ? { id: t.id, status: t.status, idempotencyKey: t.idempotencyKey, accountStatus: t.socialAccount.status, platform: t.socialAccount.platform } : null;
    },
    async requeue(targetId) {
      const r = await db.postTarget.updateMany({
        where: { id: targetId, status: "FAILED" },
        // A fresh set of attempts for the publish job's retry budget.
        data: { status: "QUEUED", attempts: 0, errorType: null, errorMessage: null, errorCode: null, platformStatus: null },
      });
      return r.count;
    },
  };
}

export const enqueuePublish = (ctx: WorkspaceContext) => async (t: { id: string; idempotencyKey: string }) => {
  await getQueue().enqueue<PublishJobData>(
    QUEUES.publish,
    { postTargetId: t.id, workspaceId: ctx.workspaceId },
    { ...PUBLISH_JOB_OPTIONS, singletonKey: t.idempotencyKey },
  );
};

/* ───────────── Refresh stats ───────────── */

/** At most one Refresh per post per 10 minutes, whoever taps it (YouTube quota is shared). */
export const REFRESH_LIMIT = { max: 1, windowMs: 10 * 60_000 } as const;
export const REFRESH_TOO_SOON = "This post was checked in the last 10 minutes. Try again in a few minutes.";

export const refreshLimitKey = (workspaceId: string, postId: string) =>
  createHash("sha256").update(`stats-refresh:${workspaceId}:${postId}`).digest("hex");

export async function refreshPostStats(
  ctx: WorkspaceContext,
  postId: string,
  deps: {
    findPublishedTargets(postId: string): Promise<{ id: string }[]>;
    enqueue(data: MetricsJobData, singletonKey: string): Promise<void>;
    /** Counts this refresh; false when the post was refreshed in the last 10 minutes. */
    allow(postId: string, now: Date): Promise<boolean>;
    now?: () => number;
  },
): Promise<ActionResult & { queued?: number }> {
  const targets = await deps.findPublishedTargets(postId);
  if (targets.length === 0) return { ok: false, status: 404, error: "That post has nothing published to check." };
  const now = deps.now?.() ?? Date.now();
  if (!(await deps.allow(postId, new Date(now)))) return { ok: false, status: 429, error: REFRESH_TOO_SOON };
  // One refresh per target per 15 minutes: the key repeats inside the window, so extra taps are no-ops.
  for (const t of targets) {
    await deps.enqueue({ postTargetId: t.id, workspaceId: ctx.workspaceId }, metricsJobKey(t.id, "refresh", now));
  }
  return { ok: true, queued: targets.length };
}

export function defaultRefreshDeps(ctx: WorkspaceContext, limits: RateLimitStore = prismaRateLimitStore) {
  const db = workspaceDb(ctx.workspaceId);
  return {
    // Removed-on-platform targets are checked too, so a video that comes back is counted again.
    findPublishedTargets: (postId: string) =>
      db.postTarget.findMany({
        where: { postId, status: "PUBLISHED", externalPostId: { not: null }, archivedAt: null },
        select: { id: true },
      }),
    allow: async (postId: string, now: Date) =>
      (await limits.hit(refreshLimitKey(ctx.workspaceId, postId), REFRESH_LIMIT.windowMs, now)) <= REFRESH_LIMIT.max,
    enqueue: async (data: MetricsJobData, singletonKey: string) => {
      await getQueue().enqueue<MetricsJobData>(QUEUES.metrics, data, { ...METRICS_JOB_OPTIONS, retryLimit: 0, singletonKey });
    },
  };
}

/* ───────────── Remove from Vywal / Restore ───────────── */

export interface ArchiveStore {
  /** Null when the post isn't in this workspace. `inFlight`: its accounts still queued or posting. */
  find(postId: string): Promise<{ id: string; archivedAt: Date | null; inFlight: number } | null>;
  /** Sets (or clears, with null) archivedAt on the post and all its targets together. */
  setArchived(postId: string, at: Date | null): Promise<void>;
}

/**
 * "Remove from Vywal" (archived = true) or "Restore". A soft delete: rows stay for audit and the
 * post still counts towards the plan; it just leaves Posts, Library and Stats.
 */
export async function setPostArchived(
  ctx: WorkspaceContext,
  postId: string,
  archived: boolean,
  store: ArchiveStore,
  now = new Date(),
): Promise<ActionResult> {
  if (!hasRole(ctx, "EDITOR")) return { ok: false, status: 403, error: "You don't have permission to remove posts in this workspace." };
  const p = await store.find(postId);
  if (!p) return { ok: false, status: 404, error: "That post isn't in this workspace." };
  if (archived && p.inFlight > 0) {
    return { ok: false, status: 409, error: "This post is still publishing. Remove it once it has finished." };
  }
  if (archived === Boolean(p.archivedAt)) return { ok: true }; // already so: a second tap changes nothing
  await store.setArchived(postId, archived ? now : null);
  return { ok: true };
}

export function prismaArchiveStore(ctx: WorkspaceContext): ArchiveStore {
  const db = workspaceDb(ctx.workspaceId);
  return {
    async find(postId) {
      const p = await db.post.findFirst({
        where: { id: postId },
        select: { id: true, archivedAt: true, _count: { select: { targets: { where: { status: { in: ["QUEUED", "POSTING"] } } } } } },
      });
      return p ? { id: p.id, archivedAt: p.archivedAt, inFlight: p._count.targets } : null;
    },
    async setArchived(postId, at) {
      await db.$transaction([
        db.post.updateMany({ where: { id: postId }, data: { archivedAt: at } }),
        db.postTarget.updateMany({ where: { postId }, data: { archivedAt: at } }),
      ]);
    },
  };
}
