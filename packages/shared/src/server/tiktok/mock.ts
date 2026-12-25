/**
 * Mock TikTok driver (PLATFORM_DRIVER=mock, docs/NO_COST_MODE.md). No network. The OAuth part sends
 * the browser to the local fake consent page; the callback then runs the same code as the real flow.
 * Refused in production by getTikTokApi().
 */
import { randomBytes } from "node:crypto";
import type { TikTokApi, TikTokCreatorInfo, TikTokTokens, TikTokUser } from "./api";
import { TIKTOK_SCOPES } from "./api";
import { chunkPlanProblem } from "./chunks";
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
  const seen = new Map<string, number>();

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
      // Like TikTok: a plan that breaks the chunk rules is refused at init.
      if (chunkPlanProblem(plan)) {
        throw mapTikTokError("invalid_params", { httpStatus: 400, platformMessage: "The chunk size is invalid" });
      }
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

    async queryVideos(_token, videoIds) {
      // Only the mock's public posts have stats, like TikTok; numbers grow with time.
      const out = new Map<string, { views: number; likes: number; comments: number; shares: number }>();
      for (const id of videoIds) {
        if (!id.startsWith("mock_post_")) continue;
        const first = (seen.get(id) ?? seen.set(id, now().getTime()).get(id))!;
        const views = 40 + Math.floor((now().getTime() - first) / 60_000) * 3;
        out.set(id, { views, likes: Math.floor(views * 0.1), comments: Math.floor(views * 0.02), shares: Math.floor(views * 0.01) });
      }
      return out;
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
