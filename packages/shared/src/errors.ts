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

export class PlatformError extends Error {
  readonly type: PlatformErrorType;
  readonly retryable: boolean;
  /** Raw platform error code, for logs. NEVER include tokens or full request bodies. */
  readonly platformCode?: string;
  /** For RATE_LIMITED: how long the platform asked us to wait. */
  readonly retryAfterSec?: number;

  constructor(
    type: PlatformErrorType,
    /** Readable message that is safe to show the user. */
    message: string,
    opts: { platformCode?: string; retryAfterSec?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: opts.cause });
    this.name = "PlatformError";
    this.type = type;
    this.retryable = RETRYABLE[type];
    this.platformCode = opts.platformCode;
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
    cause: e,
  });
}
