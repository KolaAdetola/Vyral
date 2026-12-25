/**
 * Publish job: one job per PostTarget (CLAUDE.md rule 5).
 *
 * QUEUED -> POSTING -> PUBLISHED, or back to QUEUED (retryable, pg-boss backs off) or FAILED.
 * While POSTING, platformStatus carries the detail (UPLOADING, PROCESSING) for the UI.
 * Idempotency: a PUBLISHED target is skipped; a target that already has an external id from an
 * earlier attempt (the platform has the whole upload) is resumed, never uploaded again.
 * Tokens are decrypted here, just before the platform call, and never logged (rule 2).
 */
import {
  METRICS_JOB_OPTIONS,
  METRICS_SCHEDULE_MS,
  PUBLISH_JOB_OPTIONS,
  PlatformError,
  billingEnabled,
  canPublish,
  getAdapter,
  metricsJobKey,
  toPlatformError,
  type AdapterRegistry,
  type JobOptions,
  type MetricsJobData,
  type PublishInput,
  type PublishJobData,
} from "@vywal/shared";
import { accountSession } from "./credentials";
import type { PublishStore } from "./publish-store";

/** pg-boss runs the first attempt plus `retryLimit` retries. */
export const MAX_PUBLISH_ATTEMPTS = (PUBLISH_JOB_OPTIONS.retryLimit ?? 0) + 1;

export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
}

export interface PublishDeps {
  storeFor(workspaceId: string): PublishStore;
  adapters: AdapterRegistry;
  signVideoUrl(r2Key: string): Promise<string>;
  encrypt(plaintext: string): string;
  decrypt(stored: string): string;
  log: Logger;
  now?: () => Date;
  /** Unexpected failures (UNKNOWN, after the last attempt) go to Sentry. Ids only. */
  reportError?(error: unknown, context: { job: string; errorType?: string; [id: string]: unknown }): void;
  /** Plan limits on (BILLING_ENABLED). Defaults to the env. */
  billingEnabled?: boolean;
  /** Queues the first metrics snapshot once a target is published. */
  enqueueMetrics?(data: MetricsJobData, opts: JobOptions): Promise<unknown>;
}

/** Sign the storage URL, or fail with a code (usually missing R2 settings on this service). */
async function signedVideoUrl(deps: PublishDeps, r2Key: string): Promise<string> {
  try {
    return await deps.signVideoUrl(r2Key);
  } catch (cause) {
    throw new PlatformError("UNKNOWN", "Vywal couldn't open this video in storage. Try again later.", {
      platformCode: "storage_sign_failed",
      cause,
    });
  }
}

export function handlePublish(deps: PublishDeps) {
  const now = deps.now ?? (() => new Date());

  return async function publishJob(job: { id: string; data: PublishJobData }): Promise<void> {
    const { postTargetId, workspaceId } = job.data;
    const ctx = { jobId: job.id, postTargetId, workspaceId };
    const store = deps.storeFor(workspaceId);

    const target = await store.loadTarget(postTargetId);
    if (!target) {
      // Not in this workspace (or deleted). Nothing to retry, and nothing we may touch.
      deps.log.warn("publish: target not found in workspace", ctx);
      return;
    }
    if (target.videoDeleted && target.status !== "PUBLISHED") {
      // A retry after the video was deleted from the library: fail clearly, no platform call.
      await store.markError(postTargetId, "FAILED", "INVALID_MEDIA", "This video was deleted from your library. Upload it again to post it.", "video_deleted");
      deps.log.warn("publish: video deleted", ctx);
      return;
    }
    if (target.status === "PUBLISHED") {
      deps.log.info("publish: already published, skipping", ctx);
      return;
    }

    // Plan limits (packages/shared/src/plans.ts), judged as of when the post was made, so a retry is
    // never charged again. Credits are spent only when the post is created, never here.
    if (deps.billingEnabled ?? billingEnabled()) {
      const check = await store.planCheck(postTargetId);
      if (check && !check.paidWithCredit) {
        const decision = canPublish(
          { plan: check.plan, creditBalance: 0, postsUsedThisMonth: check.postsUsedBefore },
          { billingEnabled: true },
        );
        if (!decision.ok) {
          await store.markError(postTargetId, "FAILED", "UNKNOWN", decision.reason, "plan_limit");
          deps.log.warn("publish: over the plan limit", ctx);
          return;
        }
      }
    }

    await store.markPosting(postTargetId);
    const attempt = target.attempts + 1;

    try {
      if (target.account.status !== "ACTIVE") {
        throw new PlatformError("AUTH_EXPIRED", "This account needs to be reconnected before publishing.");
      }
      const adapter = getAdapter(deps.adapters, target.account.platform);
      const session = accountSession({ ...deps, now }, store, adapter, target.account);
      await session.ensureFresh();

      // Updated by onProgress, so a second publish call (after a refresh) resumes too.
      let resumeExternalId = target.externalPostId ?? undefined;
      const onProgress: PublishInput["onProgress"] = async (stage, info) => {
        if (info?.externalPostId) resumeExternalId = info.externalPostId;
        await store.setProgress(postTargetId, stage, info?.externalPostId);
      };
      const input = {
        onProgress,
        target: {
          postTargetId,
          idempotencyKey: target.idempotencyKey,
          title: target.title,
          caption: target.caption,
          platformOptions: target.platformOptions,
        },
        video: { ...target.video, signedUrl: await signedVideoUrl(deps, target.video.r2Key) },
      };

      // An access token can be revoked before its expiry: the session refreshes once and retries once.
      const result = await session.call((account) => adapter.publish({ ...input, resumeExternalId, account }));

      await store.markPublished(postTargetId, result.externalPostId, result.externalPostUrl);
      deps.log.info("publish: published", { ...ctx, attempt });
      // First stats snapshot an hour from now; each metrics job queues the next.
      if (deps.enqueueMetrics) {
        await deps
          .enqueueMetrics(
            { postTargetId, workspaceId, step: 0 },
            {
              ...METRICS_JOB_OPTIONS,
              singletonKey: metricsJobKey(postTargetId, 0),
              startAfter: new Date(now().getTime() + METRICS_SCHEDULE_MS[0]!),
            },
          )
          .catch((e: Error) => deps.log.warn("publish: couldn't schedule metrics", { ...ctx, error: e.message }));
      }
    } catch (e) {
      const err = toPlatformError(e);
      const willRetry = err.retryable && attempt < MAX_PUBLISH_ATTEMPTS;
      await store.markError(postTargetId, willRetry ? "QUEUED" : "FAILED", err.type, err.message, err.platformCode ?? null);
      // The platform's code and its own (redacted) message: never tokens or bodies (rule 2).
      deps.log.warn("publish: failed", {
        ...ctx,
        attempt,
        platform: target.account.platform,
        errorType: err.type,
        platformCode: err.platformCode,
        platformMessage: err.platformMessage,
        willRetry,
      });
      if (err.type === "UNKNOWN" && !willRetry) {
        deps.reportError?.(e, { job: "publish", errorType: err.type, ...ctx, attempt, platform: target.account.platform });
      }
      // Rethrow a fresh error (no `cause`) so pg-boss retries without storing anything sensitive.
      if (willRetry) throw new Error(`${err.type}: ${err.message}`);
    }
  };
}
