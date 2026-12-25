/**
 * Real TikTok driver: plain fetch against TikTok's v2 API. Not called until the sandbox run
 * (docs/TIKTOK.md). Never logs tokens or bodies; errors carry TikTok's error code, and its error
 * message and log_id (redacted, for logs), never the rest of the body.
 */
import { PlatformError } from "../../errors";
import type { TikTokApi, TikTokCreatorInfo, TikTokPublishStatus, TikTokTokens, TikTokVideoStats } from "./api";
import { TIKTOK_SCOPES, TIKTOK_STATUSES } from "./api";
import { mapTikTokError } from "./errors";

export const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_API = "https://open.tiktokapis.com/v2";

export interface TikTokRealConfig {
  clientKey: string;
  clientSecret: string;
  /** Must be https and registered in the TikTok app. */
  redirectUri: string;
  /** Send PKCE to TikTok. Off by default: TikTok documents PKCE for mobile and desktop apps only. */
  usePkce: boolean;
  fetch?: typeof fetch;
}

type Json = Record<string, unknown>;

function retryAfter(res: Response): number | undefined {
  const v = Number(res.headers.get("retry-after"));
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** int64 post ids lose precision in JSON.parse, so quote them first. */
export function parseTikTokJson(text: string): Json {
  const quoted = text.replace(
    /("publicaly_available_post_id"\s*:\s*\[)([^\]]*)\]/,
    (_m, head: string, list: string) =>
      head +
      list
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => (x.startsWith('"') ? x : `"${x}"`))
        .join(",") +
      "]",
  );
  return text ? (JSON.parse(quoted) as Json) : {};
}

/** A body we can't parse (an HTML error page, an empty 502) is undefined, not a thrown SyntaxError. */
async function readJson(res: Response): Promise<Json | undefined> {
  const text = await res.text().catch(() => "");
  try {
    return parseTikTokJson(text);
  } catch {
    return undefined;
  }
}

/** TikTok's own description of an error plus its log_id (which TikTok support asks for). Logs only. */
function describe(message: unknown, logId: unknown): string | undefined {
  const parts = [typeof message === "string" ? message.trim() : "", typeof logId === "string" && logId ? `log_id ${logId}` : ""];
  return parts.filter(Boolean).join(" | ") || undefined;
}

/** No JSON at all: judge by HTTP status; a 2xx we can't read is TikTok misbehaving, so retry. */
function unreadable(res: Response): PlatformError {
  if (!res.ok) return mapTikTokError(undefined, { httpStatus: res.status, retryAfterSec: retryAfter(res) });
  return new PlatformError("PLATFORM_DOWN", "TikTok sent a response Vywal couldn't read. Vywal will try again.", {
    platformCode: "invalid_response",
  });
}

function toTokens(d: Json): TikTokTokens {
  const now = Date.now();
  return {
    accessToken: String(d.access_token),
    refreshToken: String(d.refresh_token),
    expiresAt: new Date(now + Number(d.expires_in ?? 0) * 1000),
    refreshExpiresAt: new Date(now + Number(d.refresh_expires_in ?? 0) * 1000),
    openId: String(d.open_id),
    scope: String(d.scope ?? ""),
  };
}

export function createRealTikTokApi(cfg: TikTokRealConfig): TikTokApi {
  const doFetch = cfg.fetch ?? fetch;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, init);
    } catch (cause) {
      throw new PlatformError("PLATFORM_DOWN", "Couldn't reach TikTok. Vywal will try again.", { cause });
    }
  }

  /** OAuth endpoints: form-encoded, errors as { error, error_description }. */
  async function oauth(path: string, form: Record<string, string>): Promise<Json> {
    const res = await send(`${TIKTOK_API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body: new URLSearchParams(form),
    });
    const json = await readJson(res);
    if (!json) throw unreadable(res);
    if (!res.ok || typeof json.error === "string") {
      throw mapTikTokError(typeof json.error === "string" ? json.error : undefined, {
        httpStatus: res.status,
        retryAfterSec: retryAfter(res),
        platformMessage: describe(json.error_description, json.log_id),
      });
    }
    return json;
  }

  /** Open API endpoints: Bearer token, { data, error: { code: "ok" | ... } }. */
  async function open(method: "GET" | "POST", path: string, token: string, body?: Json): Promise<Json> {
    const res = await send(`${TIKTOK_API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await readJson(res);
    if (!json) throw unreadable(res);
    const error = (json.error ?? {}) as Json;
    const code = typeof error.code === "string" ? error.code : undefined;
    if (!res.ok || code !== "ok") {
      throw mapTikTokError(code, {
        httpStatus: res.status,
        retryAfterSec: retryAfter(res),
        platformMessage: describe(error.message, error.log_id),
      });
    }
    return (json.data as Json | undefined) ?? {};
  }

  return {
    driver: "real",

    authorizeUrl({ state, codeChallenge }) {
      const url = new URL(TIKTOK_AUTHORIZE_URL);
      url.searchParams.set("client_key", cfg.clientKey);
      url.searchParams.set("scope", TIKTOK_SCOPES.join(","));
      url.searchParams.set("response_type", "code");
      url.searchParams.set("redirect_uri", cfg.redirectUri);
      url.searchParams.set("state", state);
      if (cfg.usePkce && codeChallenge) {
        url.searchParams.set("code_challenge", codeChallenge);
        url.searchParams.set("code_challenge_method", "S256");
      }
      return url.toString();
    },

    async exchangeCode({ code, codeVerifier }) {
      const form: Record<string, string> = {
        client_key: cfg.clientKey,
        client_secret: cfg.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: cfg.redirectUri,
      };
      if (cfg.usePkce && codeVerifier) form.code_verifier = codeVerifier;
      return toTokens(await oauth("/oauth/token/", form));
    },

    async refresh(refreshToken) {
      return toTokens(
        await oauth("/oauth/token/", {
          client_key: cfg.clientKey,
          client_secret: cfg.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      );
    },

    async revoke(accessToken) {
      await oauth("/oauth/revoke/", { client_key: cfg.clientKey, client_secret: cfg.clientSecret, token: accessToken });
    },

    async userInfo(accessToken) {
      const data = await open("GET", "/user/info/?fields=open_id,avatar_url,display_name", accessToken);
      const user = (data.user ?? {}) as Json;
      return {
        openId: String(user.open_id),
        displayName: String(user.display_name ?? ""),
        avatarUrl: typeof user.avatar_url === "string" ? user.avatar_url : undefined,
      };
    },

    async creatorInfo(accessToken): Promise<TikTokCreatorInfo> {
      const d = await open("POST", "/post/publish/creator_info/query/", accessToken);
      return {
        nickname: String(d.creator_nickname ?? ""),
        username: typeof d.creator_username === "string" ? d.creator_username : undefined,
        avatarUrl: typeof d.creator_avatar_url === "string" ? d.creator_avatar_url : undefined,
        privacyLevelOptions: Array.isArray(d.privacy_level_options) ? d.privacy_level_options.map(String) : [],
        commentDisabled: d.comment_disabled === true,
        duetDisabled: d.duet_disabled === true,
        stitchDisabled: d.stitch_disabled === true,
        maxVideoDurationSec: Number(d.max_video_post_duration_sec ?? 0),
        // When a creator can't post, TikTok answers with an error (e.g. spam_risk_too_many_posts),
        // which is thrown as a PlatformError instead.
        canPostNow: true,
      };
    },

    async queryVideos(accessToken, videoIds) {
      const d = await open(
        "POST",
        "/video/query/?fields=id,view_count,like_count,comment_count,share_count",
        accessToken,
        { filters: { video_ids: videoIds } },
      );
      const out = new Map<string, TikTokVideoStats>();
      for (const v of (Array.isArray(d.videos) ? d.videos : []) as Json[]) {
        out.set(String(v.id), {
          views: Number(v.view_count ?? 0),
          likes: Number(v.like_count ?? 0),
          comments: Number(v.comment_count ?? 0),
          shares: Number(v.share_count ?? 0),
        });
      }
      return out;
    },

    async initFileUpload(accessToken, post, plan) {
      const d = await open("POST", "/post/publish/video/init/", accessToken, {
        post_info: {
          title: post.title,
          privacy_level: post.privacyLevel,
          disable_comment: post.disableComment,
          disable_duet: post.disableDuet,
          disable_stitch: post.disableStitch,
          brand_content_toggle: post.brandContentToggle,
          brand_organic_toggle: post.brandOrganicToggle,
        },
        source_info: {
          source: "FILE_UPLOAD",
          video_size: plan.videoSize,
          chunk_size: plan.chunkSize,
          total_chunk_count: plan.totalChunkCount,
        },
      });
      return { publishId: String(d.publish_id), uploadUrl: String(d.upload_url) };
    },

    async putChunk(uploadUrl, chunk) {
      const res = await send(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": chunk.contentType,
          "Content-Length": String(chunk.body.byteLength),
          "Content-Range": `bytes ${chunk.start}-${chunk.end}/${chunk.total}`,
        },
        // A Node Buffer is a valid fetch body; TS types only accept ArrayBuffer-backed views.
        body: chunk.body as unknown as BodyInit,
      });
      if (res.status === 201) return "complete";
      if (res.status === 206) return "partial";
      // 403: the upload URL expired (1 hour); 404/5xx: TikTok lost it. Retrying starts a new upload.
      if (res.status === 403 || res.status === 404 || res.status >= 500) {
        throw new PlatformError("PLATFORM_DOWN", "The upload to TikTok was interrupted. Vywal will try again.", {
          platformCode: `upload_http_${res.status}`,
        });
      }
      throw new PlatformError("UNKNOWN", "TikTok rejected part of the video upload.", {
        platformCode: `upload_http_${res.status}`,
      });
    },

    async fetchStatus(accessToken, publishId): Promise<TikTokPublishStatus> {
      const d = await open("POST", "/post/publish/status/fetch/", accessToken, { publish_id: publishId });
      const status = String(d.status);
      if (!(TIKTOK_STATUSES as readonly string[]).includes(status)) {
        throw new PlatformError("UNKNOWN", "TikTok returned an unexpected post status.", { platformCode: status });
      }
      return {
        status: status as TikTokPublishStatus["status"],
        failReason: typeof d.fail_reason === "string" && d.fail_reason ? d.fail_reason : undefined,
        publicPostIds: Array.isArray(d.publicaly_available_post_id) ? d.publicaly_available_post_id.map(String) : [],
      };
    },
  };
}
