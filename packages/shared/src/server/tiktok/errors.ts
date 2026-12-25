/**
 * TikTok error codes and publish fail_reasons -> PlatformError (CLAUDE.md rule 4).
 * Codes are the ones TikTok documents for Direct Post, creator_info, status/fetch and the generic
 * v2 errors (developers.tiktok.com, read December 2026). Messages are user-safe; the raw code goes
 * in platformCode (logged, and stored on PostTarget.errorCode) and TikTok's own message in
 * platformMessage (logs only).
 */
import { PlatformError, type PlatformErrorType } from "../../errors";

const RECONNECT_SCOPE =
  "Vywal doesn't have permission to post to this TikTok account. Reconnect TikTok and allow posting when TikTok asks.";
const TOKEN_EXPIRED = "Your TikTok connection has expired. Reconnect TikTok and try again.";
const BAD_SETTINGS = "TikTok rejected the post settings. Check them and try again.";
// invalid_params covers the upload request as well as the settings (e.g. "The chunk size is invalid"):
// retrying the same request fails the same way, so it is final and the user posts again.
const BAD_REQUEST =
  "TikTok rejected the upload request, so this post wasn't published and won't be retried automatically. Post it again, and contact support if it keeps happening.";
const BAD_FILE = "TikTok couldn't accept this video file. Upload an MP4 or MOV and try again.";
const RATE_LIMITED = "TikTok is limiting requests right now. Vywal will try again shortly.";
const TIKTOK_DOWN = "TikTok is having problems right now. Vywal will try again.";
const UPLOAD_LOST = "TikTok lost track of this upload. Post it again.";

const BY_CODE: Record<string, [PlatformErrorType, string]> = {
  // Auth: Vywal refreshes the token once, then asks the user to reconnect
  access_token_invalid: ["AUTH_EXPIRED", TOKEN_EXPIRED],
  invalid_grant: ["AUTH_EXPIRED", TOKEN_EXPIRED],
  scope_not_authorized: ["AUTH_EXPIRED", RECONNECT_SCOPE],
  scope_permission_missed: ["AUTH_EXPIRED", RECONNECT_SCOPE],
  auth_removed: ["AUTH_EXPIRED", "Vywal's access was removed in TikTok. Reconnect TikTok and try again."],
  // Too much, too fast: retry later
  rate_limit_exceeded: ["RATE_LIMITED", RATE_LIMITED],
  spam_risk_too_many_posts: ["RATE_LIMITED", "This TikTok account has hit its daily posting limit. Try again tomorrow."],
  spam_risk_too_many_pending_share: ["RATE_LIMITED", "Too many TikTok posts are still processing. Try again later."],
  reached_active_user_cap: ["RATE_LIMITED", "Vywal has reached TikTok's daily limit for new creators. Try again tomorrow."],
  // The request or the video won't be accepted as is
  invalid_param: ["INVALID_MEDIA", BAD_REQUEST],
  invalid_params: ["INVALID_MEDIA", BAD_REQUEST],
  privacy_level_option_mismatch: ["INVALID_MEDIA", "That privacy option isn't available for this TikTok account. Choose another."],
  unaudited_client_can_only_post_to_private_accounts: [
    "INVALID_MEDIA",
    "Until Vywal passes TikTok's review, TikTok only accepts private posts. Set who can view it to Only me and post again.",
  ],
  url_ownership_unverified: ["INVALID_MEDIA", "TikTok couldn't verify where the video is hosted."],
  invalid_file_upload: ["INVALID_MEDIA", BAD_FILE],
  file_format_check_failed: ["INVALID_MEDIA", "TikTok couldn't read this video file. Use an MP4 or MOV."],
  duration_check_failed: ["INVALID_MEDIA", "This video is too long or too short for TikTok."],
  frame_rate_check_failed: ["INVALID_MEDIA", "TikTok doesn't accept this video's frame rate."],
  picture_size_check_failed: ["INVALID_MEDIA", "TikTok doesn't accept this video's resolution."],
  // TikTok's side
  internal_error: ["PLATFORM_DOWN", TIKTOK_DOWN],
  internal: ["PLATFORM_DOWN", TIKTOK_DOWN],
  video_pull_failed: ["PLATFORM_DOWN", "TikTok couldn't receive the video. Vywal will try again."],
  // A resumed upload TikTok no longer recognises: post again
  invalid_publish_id: ["UNKNOWN", UPLOAD_LOST],
  token_not_authorized_for_specified_publish_id: ["UNKNOWN", UPLOAD_LOST],
  // Final, not retryable
  spam_risk_user_banned_from_posting: ["UNKNOWN", "TikTok has blocked this account from posting."],
  spam_risk_text: ["UNKNOWN", "TikTok flagged the caption. Change it and try again."],
  spam_risk: ["UNKNOWN", "TikTok blocked this post as possible spam."],
  publish_cancelled: ["UNKNOWN", "The post was cancelled on TikTok."],
};

export interface TikTokErrorOpts {
  httpStatus?: number;
  retryAfterSec?: number;
  /** TikTok's error.message / error_description (and log_id), for logs. Redacted by PlatformError. */
  platformMessage?: string;
  cause?: unknown;
}

/** Whether Vywal has a specific mapping for this TikTok code. */
export function isKnownTikTokCode(code: string | undefined): boolean {
  return Boolean(code && BY_CODE[code]);
}

export function mapTikTokError(code: string | undefined, opts: TikTokErrorOpts = {}): PlatformError {
  const status = opts.httpStatus ?? 0;
  // Always keep a code: TikTok's, or the HTTP status when TikTok sent none.
  const platformCode = code || (status ? `http_${status}` : undefined);
  const base = { platformCode, platformMessage: opts.platformMessage, cause: opts.cause };
  const known = code ? BY_CODE[code] : undefined;
  if (known) return new PlatformError(known[0], known[1], { ...base, retryAfterSec: opts.retryAfterSec });
  if (status === 401) return new PlatformError("AUTH_EXPIRED", TOKEN_EXPIRED, base);
  if (status === 429) return new PlatformError("RATE_LIMITED", RATE_LIMITED, { ...base, retryAfterSec: opts.retryAfterSec });
  if (status >= 500) return new PlatformError("PLATFORM_DOWN", TIKTOK_DOWN, base);
  return new PlatformError("UNKNOWN", "TikTok couldn't publish this post. Try again, and contact support if it keeps happening.", base);
}
