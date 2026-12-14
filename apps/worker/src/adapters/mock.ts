/**
 * Mock platform adapters for no-cost mock mode (docs/NO_COST_MODE.md). DEV ONLY: createAdapters()
 * refuses PLATFORM_DRIVER=mock in production.
 *
 * Failures are triggered from the caption so every error path can be tried by hand:
 *   [fail:auth]   AUTH_EXPIRED on every attempt (the job refreshes once, then fails fast)
 *   [fail:media]  INVALID_MEDIA on every attempt
 *   [fail:rate]   RATE_LIMITED on the first attempt, then succeeds (retry with backoff)
 *   [fail:down]   PLATFORM_DOWN on the first attempt, then succeeds
 *   [fail:rate:N] / [fail:down:N]  fail the first N attempts (N >= 6 exhausts the retries)
 *   [slow]        waits 5 seconds before answering
 */
import { randomUUID } from "node:crypto";
import {
  PlatformError,
  TEXT_LIMITS,
  VIDEO_LIMITS,
  tiktokOptionsSchema,
  type CreatorInfo,
  type Metrics,
  type Platform,
  type PlatformAdapter,
  type PlatformErrorType,
  type ValidationIssue,
} from "@vywal/shared";
import { YouTubeAdapter } from "./youtube";

export const SLOW_TAG_MS = 5_000;

const FAIL_TAGS: Record<string, { type: PlatformErrorType; transient: boolean }> = {
  auth: { type: "AUTH_EXPIRED", transient: false },
  media: { type: "INVALID_MEDIA", transient: false },
  rate: { type: "RATE_LIMITED", transient: true },
  down: { type: "PLATFORM_DOWN", transient: true },
};

const MESSAGES: Record<PlatformErrorType, string> = {
  AUTH_EXPIRED: "Mock: access expired. Reconnect the account.",
  RATE_LIMITED: "Mock: rate limited. We'll retry automatically.",
  INVALID_MEDIA: "Mock: the platform rejected this video.",
  PLATFORM_DOWN: "Mock: the platform is down. We'll retry automatically.",
  UNKNOWN: "Mock: something went wrong.",
};

/** Parse the first [fail:...] tag. Transient tags fail `times` attempts (default 1). */
export function parseFailTag(caption: string): { type: PlatformErrorType; times: number } | null {
  const m = /\[fail:(auth|media|rate|down)(?::(\d+))?\]/i.exec(caption);
  if (!m) return null;
  const tag = FAIL_TAGS[m[1]!.toLowerCase()]!;
  return { type: tag.type, times: tag.transient ? Number(m[2] ?? 1) : Number.POSITIVE_INFINITY };
}

/** Deterministic per-post rate, so each mock post grows at its own pace. */
function rateFor(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 0.5 + (h % 100) / 50; // 0.5 to 2.5 views per second
}
const METRICS_EPOCH_MS = Date.UTC(2026, 0, 1);

export interface MockAdapterOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export function createMockAdapter(platform: Platform, opts: MockAdapterOptions = {}): PlatformAdapter {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  /** Attempts per idempotency key, so transient tags can fail N times and then succeed. */
  const attempts = new Map<string, number>();
  // Validation is pure, so the mock reuses the real YouTube rules.
  const youtubeRules = new YouTubeAdapter({ clientId: "mock", clientSecret: "mock" });

  const adapter: PlatformAdapter = {
    platform,

    async publish({ target }) {
      // Never reads the video: the mock is free of storage and network.
      const caption = `${target.title ?? ""} ${target.caption}`;
      if (/\[slow\]/i.test(caption)) await sleep(SLOW_TAG_MS);

      const attempt = (attempts.get(target.idempotencyKey) ?? 0) + 1;
      attempts.set(target.idempotencyKey, attempt);
      const fail = parseFailTag(caption);
      if (fail && attempt <= fail.times) {
        throw new PlatformError(fail.type, MESSAGES[fail.type], {
          platformCode: `mock:${fail.type}`,
          retryAfterSec: fail.type === "RATE_LIMITED" ? 30 : undefined,
        });
      }

      const externalPostId = `mock_${target.idempotencyKey}`;
      const externalPostUrl =
        platform === "YOUTUBE"
          ? `https://www.youtube.com/watch?v=${externalPostId}`
          : `https://www.tiktok.com/@vywal.mock/video/${externalPostId}`;
      return { externalPostId, externalPostUrl };
    },

    async fetchMetrics(_account, externalPostId): Promise<Metrics> {
      // Stateless and monotonic: grows with time, so every call returns more than the last
      // (and a worker restart never makes a snapshot go down).
      const views = Math.floor(((now() - METRICS_EPOCH_MS) / 1000) * rateFor(externalPostId) / 100);
      return {
        views,
        likes: Math.floor(views * 0.08),
        comments: Math.floor(views * 0.01),
        shares: platform === "YOUTUBE" ? 0 : Math.floor(views * 0.005),
      };
    },

    async refreshToken() {
      return {
        accessToken: `mock_access_${randomUUID()}`,
        expiresAt: new Date(now() + 3600_000).toISOString(),
      };
    },

    validate(target, video): ValidationIssue[] {
      if (platform === "YOUTUBE") return youtubeRules.validate(target, video);
      const issues: ValidationIssue[] = [];
      const limit = TEXT_LIMITS[platform].caption;
      if (target.caption.length > limit) {
        issues.push({ severity: "error", field: "caption", message: `Caption is over ${limit} characters.` });
      }
      if (!(VIDEO_LIMITS.mimeTypes as readonly string[]).includes(video.mimeType)) {
        issues.push({ severity: "error", field: "video", message: "Use an MP4 or MOV file." });
      }
      if (video.sizeBytes > VIDEO_LIMITS.maxSizeBytes || video.durationSec > VIDEO_LIMITS.maxDurationSec) {
        issues.push({ severity: "error", field: "video", message: "The video is too long or too large." });
      }
      if (platform === "TIKTOK") {
        const parsed = tiktokOptionsSchema.safeParse(target.platformOptions ?? {});
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            issues.push({ severity: "error", field: "platformOptions", message: issue.message });
          }
        }
      }
      return issues;
    },
  };

  if (platform === "TIKTOK") {
    adapter.getCreatorInfo = async (): Promise<CreatorInfo> => ({
      nickname: "Vywal Mock Creator",
      // What TikTok returns for a normal creator. Unaudited apps still post as SELF_ONLY.
      privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"],
      commentDisabled: false,
      duetDisabled: false,
      stitchDisabled: true,
      maxVideoDurationSec: 600,
      canPostNow: true,
    });
  }
  return adapter;
}
