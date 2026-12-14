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
  PUBLISH_JOB_OPTIONS,
  PlatformError,
  getAdapter,
  toPlatformError,
  type AccountCredentials,
  type AdapterRegistry,
  type PublishInput,
  type PublishJobData,
} from "@vywal/shared";
import type { PublishStore, PublishTargetRecord } from "./publish-store";

/** pg-boss runs the first attempt plus `retryLimit` retries. */
export const MAX_PUBLISH_ATTEMPTS = (PUBLISH_JOB_OPTIONS.retryLimit ?? 0) + 1;
/** Refresh when the access token expires within this window. */
const REFRESH_SKEW_MS = 60_000;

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
    if (target.status === "PUBLISHED") {
      deps.log.info("publish: already published, skipping", ctx);
      return;
    }

    await store.markPosting(postTargetId);
    const attempt = target.attempts + 1;

    try {
      if (target.account.status !== "ACTIVE") {
        throw new PlatformError("AUTH_EXPIRED", "This account needs to be reconnected before publishing.");
      }
      const adapter = getAdapter(deps.adapters, target.account.platform);
      let credentials = decryptCredentials(deps, target);
      let refreshed = false;

      const refresh = async () => {
        refreshed = true;
        try {
          const next = await adapter.refreshToken(credentials);
          await store.saveTokens(target.account.id, {
            encryptedAccessToken: deps.encrypt(next.accessToken),
            encryptedRefreshToken: next.refreshToken ? deps.encrypt(next.refreshToken) : undefined,
            tokenExpiresAt: new Date(next.expiresAt),
          });
          credentials = { ...credentials, ...next };
        } catch (e) {
          const err = toPlatformError(e);
          if (err.type === "AUTH_EXPIRED") await store.markAccountExpired(target.account.id);
          throw err;
        }
      };

      const expiresAt = target.account.tokenExpiresAt?.getTime();
      if (expiresAt !== undefined && expiresAt - now().getTime() < REFRESH_SKEW_MS) await refresh();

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
        video: { ...target.video, signedUrl: await deps.signVideoUrl(target.video.r2Key) },
      };

      let result;
      try {
        result = await adapter.publish({ ...input, resumeExternalId, account: credentials });
      } catch (e) {
        const err = toPlatformError(e);
        // An access token can be revoked before its expiry: refresh once, then retry once.
        if (err.type !== "AUTH_EXPIRED" || refreshed || !credentials.refreshToken) throw err;
        await refresh();
        result = await adapter.publish({ ...input, resumeExternalId, account: credentials });
      }

      await store.markPublished(postTargetId, result.externalPostId, result.externalPostUrl);
      deps.log.info("publish: published", { ...ctx, attempt });
    } catch (e) {
      const err = toPlatformError(e);
      const willRetry = err.retryable && attempt < MAX_PUBLISH_ATTEMPTS;
      await store.markError(postTargetId, willRetry ? "QUEUED" : "FAILED", err.type, err.message);
      deps.log.warn("publish: failed", {
        ...ctx,
        attempt,
        errorType: err.type,
        platformCode: err.platformCode,
        willRetry,
      });
      // Rethrow a fresh error (no `cause`) so pg-boss retries without storing anything sensitive.
      if (willRetry) throw new Error(`${err.type}: ${err.message}`);
    }
  };
}

function decryptCredentials(deps: PublishDeps, target: PublishTargetRecord): AccountCredentials {
  return {
    socialAccountId: target.account.id,
    externalAccountId: target.account.externalAccountId,
    accessToken: deps.decrypt(target.account.encryptedAccessToken),
    refreshToken: target.account.encryptedRefreshToken
      ? deps.decrypt(target.account.encryptedRefreshToken)
      : undefined,
    expiresAt: target.account.tokenExpiresAt?.toISOString(),
  };
}
