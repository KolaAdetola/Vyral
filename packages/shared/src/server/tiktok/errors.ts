/**
 * TikTok error codes and publish fail_reasons -> PlatformError (CLAUDE.md rule 4).
 * Messages are user-safe; the raw code goes in platformCode for logs.
 */
import { PlatformError, type PlatformErrorType } from "../../errors";

const BY_CODE: Record<string, [PlatformErrorType, string]> = {
  // Auth: reconnect
  access_token_invalid: ["AUTH_EXPIRED", "Your TikTok connection has expired. Reconnect TikTok and try again."],
  scope_not_authorized: ["AUTH_EXPIRED", "Vywal no longer has permission to post to this TikTok account. Reconnect TikTok."],
  auth_removed: ["AUTH_EXPIRED", "Vywal's access was removed in TikTok. Reconnect TikTok and try again."],
  invalid_grant: ["AUTH_EXPIRED", "Your TikTok connection has expired. Reconnect TikTok and try again."],
  // Too much, too fast: retry later
  rate_limit_exceeded: ["RATE_LIMITED", "TikTok is limiting requests right now. Vywal will try again shortly."],
  spam_risk_too_many_posts: ["RATE_LIMITED", "This TikTok account has hit its daily posting limit. Try again tomorrow."],
  spam_risk_too_many_pending_share: ["RATE_LIMITED", "Too many TikTok posts are still processing. Try again later."],
  reached_active_user_cap: ["RATE_LIMITED", "Vywal has reached TikTok's daily limit for new creators. Try again tomorrow."],
  // The request or the video won't be accepted as is
  invalid_param: ["INVALID_MEDIA", "TikTok rejected the post settings. Check them and try again."],
  privacy_level_option_mismatch: ["INVALID_MEDIA", "That privacy option isn't available for this TikTok account. Choose another."],
  unaudited_client_can_only_post_to_private_accounts: [
    "INVALID_MEDIA",
    "While Vywal is in review, TikTok only allows private (Only me) posts.",
  ],
  url_ownership_unverified: ["INVALID_MEDIA", "TikTok couldn't verify where the video is hosted."],
  file_format_check_failed: ["INVALID_MEDIA", "TikTok couldn't read this video file. Use an MP4 or MOV."],
  duration_check_failed: ["INVALID_MEDIA", "This video is too long or too short for TikTok."],
  frame_rate_check_failed: ["INVALID_MEDIA", "TikTok doesn't accept this video's frame rate."],
  picture_size_check_failed: ["INVALID_MEDIA", "TikTok doesn't accept this video's resolution."],
  // TikTok's side
  internal_error: ["PLATFORM_DOWN", "TikTok is having problems right now. Vywal will try again."],
  internal: ["PLATFORM_DOWN", "TikTok is having problems right now. Vywal will try again."],
  video_pull_failed: ["PLATFORM_DOWN", "TikTok couldn't receive the video. Vywal will try again."],
  // Final, not retryable
  spam_risk_user_banned_from_posting: ["UNKNOWN", "TikTok has blocked this account from posting."],
  spam_risk_text: ["UNKNOWN", "TikTok flagged the caption. Change it and try again."],
  spam_risk: ["UNKNOWN", "TikTok blocked this post as possible spam."],
  publish_cancelled: ["UNKNOWN", "The post was cancelled on TikTok."],
};

export function mapTikTokError(
  code: string | undefined,
  opts: { httpStatus?: number; retryAfterSec?: number; cause?: unknown } = {},
): PlatformError {
  const known = code ? BY_CODE[code] : undefined;
  if (known) {
    return new PlatformError(known[0], known[1], { platformCode: code, retryAfterSec: opts.retryAfterSec, cause: opts.cause });
  }
  const status = opts.httpStatus ?? 0;
  if (status === 401) return new PlatformError("AUTH_EXPIRED", BY_CODE.access_token_invalid![1], { platformCode: code });
  if (status === 429) {
    return new PlatformError("RATE_LIMITED", BY_CODE.rate_limit_exceeded![1], { platformCode: code, retryAfterSec: opts.retryAfterSec });
  }
  if (status >= 500) return new PlatformError("PLATFORM_DOWN", BY_CODE.internal_error![1], { platformCode: code });
  return new PlatformError("UNKNOWN", "Something went wrong while posting to TikTok.", { platformCode: code, cause: opts.cause });
}
