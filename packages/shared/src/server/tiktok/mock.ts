/**
 * Mock TikTok driver (PLATFORM_DRIVER=mock, docs/NO_COST_MODE.md). No network. The OAuth part sends
 * the browser to the local fake consent page; the callback then runs the same code as the real flow.
 * Refused in production by getTikTokApi().
 */
import { randomBytes } from "node:crypto";
import type { TikTokApi, TikTokCreatorInfo, TikTokTokens, TikTokUser } from "./api";
import { TIKTOK_SCOPES } from "./api";
import { mapTikTokError } from "./errors";

export const MOCK_AUTHORIZE_PATH = "/mock/tiktok/authorize";
export const TIKTOK_CALLBACK_PATH = "/api/oauth/tiktok/callback";
export const MOCK_CODE_PREFIX = "mock_code_";
/** A refresh token the mock refuses, to exercise the AUTH_EXPIRED -> Reconnect path. */
export const MOCK_REVOKED_REFRESH_TOKEN = "mock_refresh_revoked";

export const MOCK_TIKTOK_USER: TikTokUser = {
  openId: "mock_creator_open_id",
  displayName: "mock_creator",
  avatarUrl: "/brand/mock-avatar.svg",
};

export const MOCK_CREATOR_INFO: TikTokCreatorInfo = {
  nickname: "mock_creator",
  username: "mock_creator",
  avatarUrl: "/brand/mock-avatar.svg",
  privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
  commentDisabled: false,
  duetDisabled: false,
  // Disabled on purpose so the greyed-out state is visible in the composer.
  stitchDisabled: true,
  maxVideoDurationSec: 600,
  canPostNow: true,
};

const rand = () => randomBytes(12).toString("base64url");

function mockTokens(now: () => Date): TikTokTokens {
  const t = now().getTime();
  return {
    accessToken: `mock_access_${rand()}`,
    refreshToken: `mock_refresh_${rand()}`,
    expiresAt: new Date(t + 2 * 3600_000),
    refreshExpiresAt: new Date(t + 180 * 86400_000),
    openId: MOCK_TIKTOK_USER.openId,
    scope: TIKTOK_SCOPES.join(","),
  };
}

export function createMockTikTokApi(opts: { now?: () => Date; creatorInfo?: Partial<TikTokCreatorInfo> } = {}): TikTokApi {
  const now = opts.now ?? (() => new Date());
  const uploads = new Map<string, { total: number; received: number; done: boolean }>();
  let posts = 0;

  return {
    driver: "mock",

    authorizeUrl({ state, codeChallenge }) {
      const q = new URLSearchParams({
        client_key: "mock",
        scope: TIKTOK_SCOPES.join(","),
        response_type: "code",
        redirect_uri: TIKTOK_CALLBACK_PATH,
        state,
      });
      if (codeChallenge) q.set("code_challenge", codeChallenge);
      return `${MOCK_AUTHORIZE_PATH}?${q}`;
    },

    async exchangeCode({ code }) {
      if (!code.startsWith(MOCK_CODE_PREFIX)) throw mapTikTokError("invalid_grant");
      return mockTokens(now);
    },

    async refresh(refreshToken) {
      if (!refreshToken.startsWith("mock_") || refreshToken === MOCK_REVOKED_REFRESH_TOKEN) {
        throw mapTikTokError("invalid_grant");
      }
      return mockTokens(now);
    },

    async revoke() {},

    async userInfo() {
      return { ...MOCK_TIKTOK_USER };
    },

    async creatorInfo() {
      return { ...MOCK_CREATOR_INFO, ...opts.creatorInfo };
    },

    async initFileUpload(_token, _post, plan) {
      const publishId = `v_pub_mock_${rand()}`;
      uploads.set(publishId, { total: plan.videoSize, received: 0, done: false });
      return { publishId, uploadUrl: `mock://upload/${publishId}` };
    },

    async putChunk(uploadUrl, chunk) {
      const u = uploads.get(uploadUrl.replace("mock://upload/", ""));
      if (!u || chunk.start !== u.received) throw mapTikTokError(undefined, { httpStatus: 416 });
      u.received = chunk.end + 1;
      u.done = u.received === u.total;
      return u.done ? "complete" : "partial";
    },

    async fetchStatus(_token, publishId) {
      const u = uploads.get(publishId);
      if (!u) throw mapTikTokError("invalid_param");
      return u.done
        ? { status: "PUBLISH_COMPLETE", publicPostIds: [`mock_post_${++posts}`] }
        : { status: "PROCESSING_UPLOAD", publicPostIds: [] };
    },
  };
}
