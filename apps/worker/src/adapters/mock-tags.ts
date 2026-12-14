/**
 * Caption tags that make the mock adapters fail on purpose (docs/NO_COST_MODE.md), shared by the
 * YouTube and TikTok mocks:
 *   [fail:auth]   AUTH_EXPIRED on every attempt (the job refreshes once, then fails fast)
 *   [fail:media]  INVALID_MEDIA on every attempt
 *   [fail:rate]   RATE_LIMITED on the first attempt, then succeeds (retry with backoff)
 *   [fail:down]   PLATFORM_DOWN on the first attempt, then succeeds
 *   [fail:rate:N] / [fail:down:N]  fail the first N attempts (N >= 6 exhausts the retries)
 *   [slow]        waits 5 seconds before answering
 */
import { PlatformError, type PlatformErrorType } from "@vywal/shared";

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

export const hasSlowTag = (caption: string) => /\[slow\]/i.test(caption);

export function mockFailure(type: PlatformErrorType): PlatformError {
  return new PlatformError(type, MESSAGES[type], {
    platformCode: `mock:${type}`,
    retryAfterSec: type === "RATE_LIMITED" ? 30 : undefined,
  });
}

/** Counts attempts per idempotency key, so transient tags fail N times and then succeed. */
export function attemptCounter() {
  const attempts = new Map<string, number>();
  return (key: string) => {
    const n = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, n);
    return n;
  };
}
