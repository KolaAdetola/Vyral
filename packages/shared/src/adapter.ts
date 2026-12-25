import { PlatformError, type PlatformErrorType } from "./errors";

export const PLATFORMS = ["YOUTUBE", "TIKTOK", "INSTAGRAM"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Decrypted credentials for one connected account. Never log this object. */
export interface AccountCredentials {
  socialAccountId: string;
  externalAccountId: string;
  accessToken: string;
  refreshToken?: string;
  /** ISO timestamp, if the platform tells us. */
  expiresAt?: string;
}

export interface TokenRefreshResult {
  accessToken: string;
  /** Some platforms rotate the refresh token. Persist it when present. */
  refreshToken?: string;
  expiresAt: string;
}

export interface PublishVideo {
  /** Short-lived signed R2 URL. Instagram and TikTok PULL_FROM_URL need a URL the platform can fetch. */
  signedUrl: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
}

export interface PublishTarget {
  postTargetId: string;
  /** Stable per target. Pass to the platform where supported so a retry can never double-post. */
  idempotencyKey: string;
  title?: string;
  caption: string;
  /** Platform-specific options, validated by the platform's Zod schema before it gets here. */
  platformOptions?: Record<string, unknown>;
}

/** Detail shown while a target is POSTING (PostTarget.platformStatus). */
export type PublishStage = "UPLOADING" | "PROCESSING";

export interface PublishInput {
  target: PublishTarget;
  video: PublishVideo;
  account: AccountCredentials;
  /**
   * Optional progress callback. Pass `externalPostId` as soon as the platform has accepted the
   * whole upload, so a retry after a crash can resume (resumeExternalId) instead of re-posting.
   */
  onProgress?: (stage: PublishStage, info?: { externalPostId?: string }) => Promise<void> | void;
  /** Set on a retry when an earlier attempt already got an external id: resume, never re-upload. */
  resumeExternalId?: string;
}

export interface PublishResult {
  externalPostId: string;
  externalPostUrl?: string;
}

export interface Metrics {
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

/** TikTok requires fetching creator info on every post page render. Other platforms omit this. */
export interface CreatorInfo {
  nickname: string;
  avatarUrl?: string;
  /** TikTok: only these privacy levels may be offered in the UI. */
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoDurationSec: number;
  /** False means the creator cannot post right now: stop and ask the user to try later. */
  canPostNow: boolean;
}

/**
 * The contract every platform implements. Defined in Phase 0 so YouTube (Femi) and TikTok (Kola)
 * plug into the same worker. Adapters:
 *  - throw PlatformError (never raw errors) with a user-safe message;
 *  - never log tokens or full request bodies;
 *  - hold no state, so they run in any worker instance.
 */
export interface PlatformAdapter {
  readonly platform: Platform;

  /** Publish one video. Returns the external post id and URL. */
  publish(input: PublishInput): Promise<PublishResult>;

  /**
   * Fetch normalized stats for a published post. Null when the platform has no stats for it, e.g.
   * a private TikTok post (no public id) or a video that was deleted on the platform.
   */
  fetchMetrics(account: AccountCredentials, externalPostId: string): Promise<Metrics | null>;

  /** Exchange the refresh token for a new access token. Throw AUTH_EXPIRED if it cannot. */
  refreshToken(account: AccountCredentials): Promise<TokenRefreshResult>;

  /** Pre-publish check for composer warnings (length limits, duration, format). No network calls. */
  validate(target: PublishTarget, video: PublishVideo): ValidationIssue[];

  /** TikTok only. Called whenever the composer renders. */
  getCreatorInfo?(account: AccountCredentials): Promise<CreatorInfo>;
}

export interface ValidationIssue {
  severity: "error" | "warning";
  field: "title" | "caption" | "video" | "platformOptions";
  message: string;
}

/** What the API stores on post_targets when a publish fails. */
export interface PublishFailure {
  errorType: PlatformErrorType;
  errorMessage: string;
  retryable: boolean;
}

export function toPublishFailure(e: PlatformError): PublishFailure {
  return { errorType: e.type, errorMessage: e.message, retryable: e.retryable };
}

/** Adapters are looked up by platform. The worker builds this registry at startup. */
export type AdapterRegistry = Partial<Record<Platform, PlatformAdapter>>;

export function getAdapter(registry: AdapterRegistry, platform: Platform): PlatformAdapter {
  const adapter = registry[platform];
  if (!adapter) {
    // The worker was started without this platform's settings (it logs which ones at startup).
    throw new PlatformError("UNKNOWN", "Vywal can't post to this platform right now. Try again later.", {
      platformCode: "adapter_not_configured",
      platformMessage: `No adapter registered for ${platform}`,
    });
  }
  return adapter;
}
