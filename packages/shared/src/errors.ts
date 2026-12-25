import { redactText } from "./telemetry";

/**
 * Every platform error is mapped to one of these so the worker and the UI handle failures the
 * same way regardless of which platform produced them.
 */
export const PLATFORM_ERROR_TYPES = [
  "AUTH_EXPIRED",
  "RATE_LIMITED",
  "INVALID_MEDIA",
  "PLATFORM_DOWN",
  "UNKNOWN",
] as const;
export type PlatformErrorType = (typeof PLATFORM_ERROR_TYPES)[number];

/** Retry policy from the tech doc: transient errors retry with backoff; auth and media fail fast. */
export const RETRYABLE: Record<PlatformErrorType, boolean> = {
  AUTH_EXPIRED: false, // fail fast, show reconnect prompt (a token REFRESH is tried first, once)
  RATE_LIMITED: true,
  INVALID_MEDIA: false,
  PLATFORM_DOWN: true,
  UNKNOWN: false,
};

/** Longest platform message kept for logs. */
export const PLATFORM_MESSAGE_MAX = 300;

export class PlatformError extends Error {
  readonly type: PlatformErrorType;
  readonly retryable: boolean;
  /**
   * Raw platform error code (e.g. TikTok's `scope_not_authorized`), or one of ours for failures
   * before the platform call (`token_decrypt_failed`). Logged and stored on PostTarget.errorCode.
   */
  readonly platformCode?: string;
  /**
   * The platform's own description of the error, for logs only (never shown to the user).
   * Token-shaped strings and URL queries are redacted and it is cut to PLATFORM_MESSAGE_MAX.
   */
  readonly platformMessage?: string;
  /** For RATE_LIMITED: how long the platform asked us to wait. */
  readonly retryAfterSec?: number;

  constructor(
    type: PlatformErrorType,
    /** Readable message that is safe to show the user. */
    message: string,
    opts: { platformCode?: string; platformMessage?: string; retryAfterSec?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: opts.cause });
    this.name = "PlatformError";
    this.type = type;
    this.retryable = RETRYABLE[type];
    this.platformCode = opts.platformCode;
    this.platformMessage = opts.platformMessage ? redactText(opts.platformMessage).slice(0, PLATFORM_MESSAGE_MAX) : undefined;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

export function isPlatformError(e: unknown): e is PlatformError {
  return e instanceof PlatformError;
}

/** Wrap anything thrown by an adapter so callers only ever see PlatformError. */
export function toPlatformError(e: unknown): PlatformError {
  if (isPlatformError(e)) return e;
  return new PlatformError("UNKNOWN", "Something went wrong while talking to the platform.", {
    platformCode: unexpectedErrorCode(e),
    cause: e,
  });
}

/**
 * "unexpected_TypeError": names what was thrown without its message, which could carry a signed URL.
 * A Node system error adds its code: "unexpected_Error_ECONNRESET".
 */
export function unexpectedErrorCode(e: unknown): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "").slice(0, 40);
  const name = clean(e instanceof Error ? e.name : typeof e) || "error";
  const code = e instanceof Error ? (e as Error & { code?: unknown }).code : undefined;
  const sys = typeof code === "string" ? clean(code) : "";
  return sys ? `unexpected_${name}_${sys}` : `unexpected_${name}`;
}
