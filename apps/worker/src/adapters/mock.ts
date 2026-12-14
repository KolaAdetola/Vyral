/**
 * Mock platform adapters for no-cost mock mode (docs/NO_COST_MODE.md). DEV ONLY: createAdapters()
 * refuses PLATFORM_DRIVER=mock in production.
 *
 * Failures are triggered from the caption: see mock-tags.ts for [fail:...] and [slow].
 * The TikTok mock (tiktok.mock.ts) builds on this one and adds the upload/processing stages.
 */
import { randomUUID } from "node:crypto";
import {
  TEXT_LIMITS,
  VIDEO_LIMITS,
  type Metrics,
  type Platform,
  type PlatformAdapter,
  type ValidationIssue,
} from "@vywal/shared";
import { attemptCounter, hasSlowTag, mockFailure, parseFailTag, SLOW_TAG_MS } from "./mock-tags";
import { validateTikTok } from "./tiktok";
import { YouTubeAdapter } from "./youtube";

export { parseFailTag, SLOW_TAG_MS } from "./mock-tags";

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
  const nextAttempt = attemptCounter();
  // Validation is pure, so the mock reuses the real YouTube rules.
  const youtubeRules = new YouTubeAdapter({ clientId: "mock", clientSecret: "mock" });

  const adapter: PlatformAdapter = {
    platform,

    async publish({ target }) {
      // Never reads the video: the mock is free of storage and network.
      const caption = `${target.title ?? ""} ${target.caption}`;
      if (hasSlowTag(caption)) await sleep(SLOW_TAG_MS);

      const attempt = nextAttempt(target.idempotencyKey);
      const fail = parseFailTag(caption);
      if (fail && attempt <= fail.times) throw mockFailure(fail.type);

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
      if (platform === "TIKTOK") return validateTikTok(target, video);
      const issues: ValidationIssue[] = [];
      const limit = TEXT_LIMITS[platform].caption;
      if (target.caption.length > limit) {
        issues.push({ severity: "error", field: "caption", message: `Caption is over ${limit} characters.` });
      }
      if (!(VIDEO_LIMITS.mimeTypes as readonly string[]).includes(video.mimeType)) {
        issues.push({ severity: "error", field: "video", message: "Use an MP4 or MOV file." });
      }
      return issues;
    },
  };

  return adapter;
}
