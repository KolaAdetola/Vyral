/**
 * Metrics job: one stats snapshot for one published PostTarget (CLAUDE.md rule 9: a new Metric row
 * every time, never an overwrite).
 *
 * Snapshots follow METRICS_SCHEDULE_MS from the moment the post went live. Each scheduled job
 * queues the NEXT one before fetching, so a failed fetch costs one snapshot, never the rest. A
 * one-off refresh (no `step`) queues nothing.
 *
 * Removed on the platform: the YouTube adapter throws on every network, auth and API error, and
 * returns null only when videos.list answered successfully without the video. So for YouTube a null
 * marks the target removed; numbers coming back clear it. TikTok returns null for private posts, so
 * nothing is inferred there. An error never marks anything.
 */
import {
  METRICS_JOB_OPTIONS,
  METRICS_SCHEDULE_MS,
  getAdapter,
  metricsJobKey,
  toPlatformError,
  type AdapterRegistry,
  type JobOptions,
  type MetricsJobData,
} from "@vywal/shared";
import { accountSession } from "./credentials";
import type { MetricsStore } from "./metrics-store";
import type { Logger } from "./publish";

export interface MetricsDeps {
  storeFor(workspaceId: string): MetricsStore;
  adapters: AdapterRegistry;
  enqueue(data: MetricsJobData, opts: JobOptions): Promise<unknown>;
  encrypt(plaintext: string): string;
  decrypt(stored: string): string;
  log: Logger;
  now?: () => Date;
}

export function handleMetrics(deps: MetricsDeps) {
  const now = deps.now ?? (() => new Date());

  return async function metricsJob(job: { id: string; data: MetricsJobData }): Promise<void> {
    const { postTargetId, workspaceId, step } = job.data;
    const ctx = { jobId: job.id, postTargetId, workspaceId, step };
    const store = deps.storeFor(workspaceId);

    const target = await store.loadTarget(postTargetId);
    if (!target || target.status !== "PUBLISHED" || !target.externalPostId) {
      // Not in this workspace, deleted, or never published: nothing to measure, nothing to schedule.
      deps.log.info("metrics: target not measurable, stopping", ctx);
      return;
    }
    if (target.archived) {
      // Removed from Vywal: no more snapshots (a manual Refresh after Restore measures it again).
      deps.log.info("metrics: post removed from Vywal, stopping", ctx);
      return;
    }

    if (step !== undefined) {
      const next = step + 1;
      const offset = METRICS_SCHEDULE_MS[next];
      if (offset !== undefined) {
        const from = (target.publishedAt ?? now()).getTime();
        await deps.enqueue(
          { postTargetId, workspaceId, step: next },
          {
            ...METRICS_JOB_OPTIONS,
            singletonKey: metricsJobKey(postTargetId, next),
            // Never in the past: a late job (sleeping worker) still spaces the next one out.
            startAfter: new Date(Math.max(from + offset, now().getTime() + 60_000)),
          },
        );
      }
    }

    if (target.account.status !== "ACTIVE") {
      // The account needs reconnecting; later snapshots will work again once it is.
      deps.log.info("metrics: account not active, skipping", ctx);
      return;
    }

    try {
      const adapter = getAdapter(deps.adapters, target.account.platform);
      const session = accountSession({ ...deps, now }, store, adapter, target.account);
      await session.ensureFresh();
      const externalPostId = target.externalPostId;
      const metrics = await session.call((account) => adapter.fetchMetrics(account, externalPostId));
      if (!metrics) {
        const gone = target.account.platform === "YOUTUBE";
        // Keep the first time it was seen gone.
        await store.markChecked(postTargetId, now(), gone ? (target.removedOnPlatformAt ?? now()) : undefined);
        deps.log.info(gone ? "metrics: video no longer on YouTube" : "metrics: platform has no stats for this post", ctx);
        return;
      }
      await store.insertMetric(postTargetId, metrics, now());
      await store.markChecked(postTargetId, now(), null);
      deps.log.info("metrics: saved", ctx);
    } catch (e) {
      const err = toPlatformError(e);
      deps.log.warn("metrics: failed", {
        ...ctx,
        errorType: err.type,
        platformCode: err.platformCode,
        platformMessage: err.platformMessage,
        willRetry: err.retryable,
      });
      // pg-boss retries transient failures (METRICS_JOB_OPTIONS); the rest just skip this snapshot.
      // A fresh error, so nothing platform-specific is stored with the job.
      if (err.retryable) throw new Error(`${err.type}: ${err.message}`);
    }
  };
}
