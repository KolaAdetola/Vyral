/**
 * Real YouTube connect driver: plain fetch against Google's OAuth and the YouTube Data API.
 * Never logs tokens or bodies; errors carry only the status and Google's reason code.
 */
import { PlatformError } from "../../errors";
import type { YouTubeChannel, YouTubeConnectApi, YouTubeTokens } from "./api";
import { YOUTUBE_SCOPES } from "./api";
import { mapYouTubeError, readGoogleErrorBody } from "./errors";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const YOUTUBE_CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

export interface YouTubeRealConfig {
  clientId: string;
  clientSecret: string;
  /** Registered on the Google OAuth client. */
  redirectUri: string;
  fetch?: typeof fetch;
}

export function createRealYouTubeApi(cfg: YouTubeRealConfig): YouTubeConnectApi {
  const doFetch = cfg.fetch ?? fetch;

  async function send(url: string, init?: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, init);
    } catch (cause) {
      throw new PlatformError("PLATFORM_DOWN", "Couldn't reach YouTube. Try again.", { cause });
    }
  }

  return {
    driver: "real",

    authorizeUrl({ state, codeChallenge }) {
      const q = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: cfg.redirectUri,
        response_type: "code",
        scope: YOUTUBE_SCOPES.join(" "),
        // A refresh token, so the worker can publish while the user is away.
        access_type: "offline",
        // Always show consent, so Google always returns a refresh token (also on reconnect).
        prompt: "consent",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      return `${GOOGLE_AUTHORIZE_URL}?${q}`;
    },

    async exchangeCode({ code, codeVerifier }): Promise<YouTubeTokens> {
      const res = await send(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          code_verifier: codeVerifier,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: cfg.redirectUri,
          grant_type: "authorization_code",
        }),
      });
      if (!res.ok) throw mapYouTubeError(res.status, await readGoogleErrorBody(res));
      const d = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
      if (!d.access_token) throw new PlatformError("UNKNOWN", "Google didn't return an access token.");
      return {
        accessToken: d.access_token,
        refreshToken: d.refresh_token || undefined,
        expiresAt: new Date(Date.now() + Number(d.expires_in ?? 0) * 1000),
        scope: d.scope ?? "",
      };
    },

    async channel(accessToken): Promise<YouTubeChannel | null> {
      const res = await send(YOUTUBE_CHANNELS_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!res.ok) throw mapYouTubeError(res.status, await readGoogleErrorBody(res));
      const d = (await res.json()) as {
        items?: { id?: string; snippet?: { title?: string; thumbnails?: Record<string, { url?: string }> } }[];
      };
      const item = d.items?.[0];
      if (!item?.id) return null;
      const t = item.snippet?.thumbnails ?? {};
      return {
        channelId: item.id,
        title: item.snippet?.title || "YouTube channel",
        avatarUrl: t.medium?.url ?? t.default?.url ?? t.high?.url,
      };
    },

    async revoke(token) {
      const res = await send(GOOGLE_REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
      });
      // 400 invalid_token means it is already gone, which is what we wanted.
      if (!res.ok && res.status !== 400) throw mapYouTubeError(res.status, await readGoogleErrorBody(res));
    },
  };
}
