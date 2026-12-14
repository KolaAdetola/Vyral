/**
 * YouTube connect client (Google OAuth for publishing, plus the channel lookup). Used by the web
 * app; the worker's YouTubeAdapter does the uploading and token refresh.
 *
 * This is NOT Google sign-in (CLAUDE.md rule 3): it uses its own client (YOUTUBE_CLIENT_ID), asks
 * only for YouTube scopes (no openid, email or profile) and stores the result in SocialAccount.
 */
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  // Channel name and picture at connect time, and view counts for metrics.
  "https://www.googleapis.com/auth/youtube.readonly",
] as const;

/** Publishing is impossible without this one, so a connect that didn't grant it is refused. */
export const YOUTUBE_UPLOAD_SCOPE = YOUTUBE_SCOPES[0];

export const YOUTUBE_CALLBACK_PATH = "/api/oauth/youtube/callback";

export interface YouTubeTokens {
  accessToken: string;
  /** Google sends it on first consent; we always ask with prompt=consent, but it can still be absent. */
  refreshToken?: string;
  /** Access tokens last about 1 hour. */
  expiresAt: Date;
  /** Space-separated, as Google returns it. With granular consent the user may untick scopes. */
  scope: string;
}

export interface YouTubeChannel {
  channelId: string;
  title: string;
  avatarUrl?: string;
}

export interface YouTubeConnectApi {
  readonly driver: "real" | "mock";
  /** Where to send the browser. The mock returns a same-site path. */
  authorizeUrl(p: { state: string; codeChallenge: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string }): Promise<YouTubeTokens>;
  /** The channel the user picked on Google's screen, or null if the Google account has none. */
  channel(accessToken: string): Promise<YouTubeChannel | null>;
  /** Revokes the whole grant. Pass the refresh token when there is one. */
  revoke(token: string): Promise<void>;
}

export function hasUploadScope(scope: string): boolean {
  return scope.split(/\s+/).includes(YOUTUBE_UPLOAD_SCOPE);
}
