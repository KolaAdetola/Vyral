/**
 * Mock YouTube connect driver (PLATFORM_DRIVER=mock, docs/NO_COST_MODE.md). No network. Sends the
 * browser to the local fake consent page; the callback then runs the same code as the real flow.
 * Refused in production by getYouTubeApi().
 */
import { randomBytes } from "node:crypto";
import type { YouTubeChannel, YouTubeConnectApi } from "./api";
import { YOUTUBE_CALLBACK_PATH, YOUTUBE_SCOPES } from "./api";
import { mapYouTubeError } from "./errors";

export const MOCK_YOUTUBE_AUTHORIZE_PATH = "/mock/youtube/authorize";
export const MOCK_YOUTUBE_CODE_PREFIX = "mock_yt_code_";
/** Codes the mock consent page can send to exercise the failure paths. */
export const MOCK_YOUTUBE_NO_CHANNEL_CODE = `${MOCK_YOUTUBE_CODE_PREFIX}no_channel`;
export const MOCK_YOUTUBE_NO_UPLOAD_CODE = `${MOCK_YOUTUBE_CODE_PREFIX}no_upload`;

export const MOCK_YOUTUBE_CHANNEL: YouTubeChannel = {
  channelId: "UCmock_channel_0001",
  title: "Mock Channel",
  avatarUrl: "/brand/mock-avatar.svg",
};

const rand = () => randomBytes(12).toString("base64url");

export function createMockYouTubeApi(opts: { now?: () => Date } = {}): YouTubeConnectApi {
  const now = opts.now ?? (() => new Date());
  const noChannel = new Set<string>();

  return {
    driver: "mock",

    authorizeUrl({ state, codeChallenge }) {
      const q = new URLSearchParams({
        client_id: "mock",
        redirect_uri: YOUTUBE_CALLBACK_PATH,
        response_type: "code",
        scope: YOUTUBE_SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      return `${MOCK_YOUTUBE_AUTHORIZE_PATH}?${q}`;
    },

    async exchangeCode({ code }) {
      if (!code.startsWith(MOCK_YOUTUBE_CODE_PREFIX)) throw mapYouTubeError(400, { error: "invalid_grant" });
      const accessToken = `mock_yt_access_${rand()}`;
      if (code === MOCK_YOUTUBE_NO_CHANNEL_CODE) noChannel.add(accessToken);
      const scope = code === MOCK_YOUTUBE_NO_UPLOAD_CODE ? YOUTUBE_SCOPES[1] : YOUTUBE_SCOPES.join(" ");
      return {
        accessToken,
        refreshToken: `mock_yt_refresh_${rand()}`,
        expiresAt: new Date(now().getTime() + 3600_000),
        scope,
      };
    },

    async channel(accessToken) {
      return noChannel.has(accessToken) ? null : { ...MOCK_YOUTUBE_CHANNEL };
    },

    async revoke() {},
  };
}
