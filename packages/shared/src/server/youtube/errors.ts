/**
 * Google / YouTube error mapping, shared by the web connect flow and the worker adapter.
 * Only the HTTP status and Google's reason code are read: bodies are never logged or returned.
 */
import { PlatformError, type PlatformErrorType } from "../../errors";

export interface GoogleErrorBody {
  error?: { code?: number; errors?: { reason?: string }[] } | string;
}

const AUTH_REASONS = new Set(["authError", "youtubeSignupRequired", "forbidden", "insufficientPermissions"]);
const RATE_REASONS = new Set(["quotaExceeded", "rateLimitExceeded", "userRateLimitExceeded", "uploadLimitExceeded"]);

export const YOUTUBE_MESSAGES: Record<PlatformErrorType, string> = {
  AUTH_EXPIRED: "YouTube access has expired or was revoked. Reconnect the YouTube account.",
  RATE_LIMITED: "YouTube is limiting uploads right now. We'll retry automatically.",
  INVALID_MEDIA: "YouTube rejected this video or its details. Check the file and the title.",
  PLATFORM_DOWN: "YouTube is having trouble right now. We'll retry automatically.",
  UNKNOWN: "Something went wrong while publishing to YouTube.",
};

/** Map an HTTP status plus Google's error reason to our error type. Pure, so it is unit-tested. */
export function mapYouTubeError(
  status: number,
  body: GoogleErrorBody | undefined,
  retryAfterHeader?: string | null,
): PlatformError {
  const reason =
    typeof body?.error === "object" ? body.error.errors?.[0]?.reason : (body?.error as string | undefined);
  const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) || undefined : undefined;

  let type: PlatformErrorType;
  if (reason && RATE_REASONS.has(reason)) type = "RATE_LIMITED";
  else if (reason === "invalid_grant" || (reason && AUTH_REASONS.has(reason))) type = "AUTH_EXPIRED";
  else if (status === 401) type = "AUTH_EXPIRED";
  else if (status === 429) type = "RATE_LIMITED";
  else if (status === 403) type = "AUTH_EXPIRED";
  else if (status === 400 || status === 413 || status === 415) type = "INVALID_MEDIA";
  else if (status >= 500) type = "PLATFORM_DOWN";
  else type = "UNKNOWN";

  return new PlatformError(type, YOUTUBE_MESSAGES[type], {
    platformCode: reason ? `${status}:${reason}` : String(status),
    retryAfterSec,
  });
}

export async function readGoogleErrorBody(res: Response): Promise<GoogleErrorBody | undefined> {
  try {
    return (await res.json()) as GoogleErrorBody;
  } catch {
    return undefined;
  }
}
