/**
 * Posts and Stats data for the web app. Every query goes through workspaceDb(ctx.workspaceId), so
 * a post, target or metric from another workspace is simply "not found" (CLAUDE.md rule 1).
 * Retry and Refresh take their store and queue as dependencies so the rules are unit-tested.
 */
import { workspaceDb } from "@vywal/db";
import {
  METRICS_JOB_OPTIONS,
  PUBLISH_JOB_OPTIONS,
  QUEUES,
  metricsJobKey,
  type MetricsJobData,
  type PublishJobData,
} from "@vywal/shared";
import { hasRole, type WorkspaceContext } from "./permissions";
import { getQueue } from "./queue";
import type { Snapshot } from "./stats-view";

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

/** The workspace's newest posts with each account's status. */
export async function listPosts(ctx: WorkspaceContext, take = 50) {
  return workspaceDb(ctx.workspaceId).post.findMany({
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

/** Posts with at least one published account, newest first, for the Stats picker. */
export async function listPublishedPosts(ctx: WorkspaceContext, take = 30) {
  return workspaceDb(ctx.workspaceId).post.findMany({
    where: { targets: { some: { status: "PUBLISHED" } } },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, createdAt: true, sharedTitle: true, sharedCaption: true },
  });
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

export async function refreshPostStats(
  ctx: WorkspaceContext,
  postId: string,
  deps: {
    findPublishedTargets(postId: string): Promise<{ id: string }[]>;
    enqueue(data: MetricsJobData, singletonKey: string): Promise<void>;
    now?: () => number;
  },
): Promise<ActionResult & { queued?: number }> {
  const targets = await deps.findPublishedTargets(postId);
  if (targets.length === 0) return { ok: false, status: 404, error: "That post has nothing published to check." };
  const now = deps.now?.() ?? Date.now();
  // One refresh per target per 15 minutes: the key repeats inside the window, so extra taps are no-ops.
  for (const t of targets) {
    await deps.enqueue({ postTargetId: t.id, workspaceId: ctx.workspaceId }, metricsJobKey(t.id, "refresh", now));
  }
  return { ok: true, queued: targets.length };
}

export function defaultRefreshDeps(ctx: WorkspaceContext) {
  const db = workspaceDb(ctx.workspaceId);
  return {
    findPublishedTargets: (postId: string) =>
      db.postTarget.findMany({ where: { postId, status: "PUBLISHED", externalPostId: { not: null } }, select: { id: true } }),
    enqueue: async (data: MetricsJobData, singletonKey: string) => {
      await getQueue().enqueue<MetricsJobData>(QUEUES.metrics, data, { ...METRICS_JOB_OPTIONS, retryLimit: 0, singletonKey });
    },
  };
}
