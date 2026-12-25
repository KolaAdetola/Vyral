import { describe, expect, it } from "vitest";
import { PlatformError } from "../errors";
import { VIDEO_LIMITS } from "../limits";
import {
  codeChallenge,
  createCodeVerifier,
  createMockTikTokApi,
  createRealTikTokApi,
  createState,
  getTikTokApi,
  hashState,
  mapTikTokError,
  MOCK_REVOKED_REFRESH_TOKEN,
  parseTikTokJson,
  planChunks,
  tikTokConfigFromEnv,
  TIKTOK_CHUNK_SIZE,
  chunkPlanProblem,
  lastChunkSize,
} from "../server/tiktok";

const MB = 1024 * 1024;

describe("planChunks (TikTok FILE_UPLOAD rules)", () => {
  /** TikTok's rules, checked on the plan itself rather than trusted from planChunks. */
  function expectFollowsTikTokRules(size: number) {
    const p = planChunks(size);
    expect(chunkPlanProblem(p)).toBeNull();
    expect(p.videoSize).toBe(size);
    expect(p.totalChunkCount).toBe(Math.floor(size / p.chunkSize));
    const lengths = p.chunks.map((c) => c.end - c.start + 1);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(size);
    if (p.totalChunkCount === 1) {
      expect(p.chunkSize).toBe(size); // a single chunk is the whole video
    } else {
      for (const len of lengths.slice(0, -1)) {
        expect(len).toBe(p.chunkSize);
        expect(len).toBeGreaterThanOrEqual(5 * MB);
        expect(len).toBeLessThanOrEqual(64 * MB);
      }
    }
    expect(lengths.at(-1)).toBe(size - p.chunkSize * (p.totalChunkCount - 1));
    expect(lengths.at(-1)!).toBeLessThanOrEqual(128 * MB);
    return { ...p, lengths };
  }

  it("sends a 3 MB video whole, as one chunk", () => {
    const p = expectFollowsTikTokRules(3 * MB);
    expect(p).toMatchObject({ chunkSize: 3 * MB, totalChunkCount: 1 });
    expect(p.chunks).toEqual([{ start: 0, end: 3 * MB - 1 }]);
  });

  it("sends a 5 MB video whole, as one chunk", () => {
    expect(expectFollowsTikTokRules(5 * MB)).toMatchObject({ chunkSize: 5 * MB, totalChunkCount: 1 });
  });

  it("sends a video of exactly one chunk_size as one chunk", () => {
    expect(expectFollowsTikTokRules(TIKTOK_CHUNK_SIZE)).toMatchObject({ chunkSize: TIKTOK_CHUNK_SIZE, totalChunkCount: 1 });
  });

  it("splits a 17 MB video in two instead of declaring one 10 MB chunk", () => {
    const p = expectFollowsTikTokRules(17 * MB);
    expect(p.totalChunkCount).toBe(2);
    expect(p.chunkSize).toBe(8.5 * MB);
    expect(p.lengths).toEqual([8.5 * MB, 8.5 * MB]);
  });

  it("splits the video TikTok rejected (17,735,495 bytes) into two valid chunks", () => {
    const size = 17_735_495;
    const p = expectFollowsTikTokRules(size);
    expect(p).toMatchObject({ chunkSize: 8_867_747, totalChunkCount: 2 });
    expect(p.lengths).toEqual([8_867_747, 8_867_748]);
    // The plan that failed: one 10 MB chunk declared for the whole 17 MB video.
    const old = { videoSize: size, chunkSize: 10 * MB, totalChunkCount: 1, chunks: [{ start: 0, end: size - 1 }] };
    expect(chunkPlanProblem(old)).toMatch(/single chunk must be the whole video/);
  });

  it("uses 10 MB chunks for 49 MB, with the remainder on the last chunk", () => {
    const p = expectFollowsTikTokRules(49 * MB);
    expect(p).toMatchObject({ chunkSize: 10 * MB, totalChunkCount: 4 });
    expect(p.lengths).toEqual([10 * MB, 10 * MB, 10 * MB, 19 * MB]);
    expect(lastChunkSize(p)).toBe(19 * MB);
  });

  it("puts a small remainder on the last chunk", () => {
    const size = 30 * MB + 7;
    const p = expectFollowsTikTokRules(size);
    expect(p.totalChunkCount).toBe(3);
    expect(p.lengths).toEqual([10 * MB, 10 * MB, 10 * MB + 7]);
    expect(p.chunks.at(-1)).toEqual({ start: 20 * MB, end: size - 1 });
  });

  it("covers every byte exactly once for the 200 MB maximum", () => {
    const p = expectFollowsTikTokRules(VIDEO_LIMITS.maxSizeBytes);
    expect(p).toMatchObject({ chunkSize: 10 * MB, totalChunkCount: 20 });
    let next = 0;
    for (const c of p.chunks) {
      expect(c.start).toBe(next);
      next = c.end + 1;
    }
    expect(next).toBe(VIDEO_LIMITS.maxSizeBytes);
  });

  it("follows the rules for every size up to 200 MB, around each chunk boundary", () => {
    const sizes = new Set<number>([1, 2]);
    for (let mb = 1; mb <= 200; mb++) for (const d of [-1, 0, 1, 123_457]) sizes.add(mb * MB + d);
    for (const size of sizes) if (size > 0 && size <= VIDEO_LIMITS.maxSizeBytes) expectFollowsTikTokRules(size);
  });

  it("refuses chunk sizes outside 5 to 64 MB and empty videos", () => {
    expect(() => planChunks(100 * MB, 4 * MB)).toThrow();
    expect(() => planChunks(100 * MB, 65 * MB)).toThrow();
    expect(() => planChunks(0)).toThrow();
  });

  it("still follows the rules with a 64 MB preferred chunk", () => {
    for (const size of [64 * MB, 64 * MB + 1, 100 * MB, 128 * MB - 1, 200 * MB]) {
      expect(chunkPlanProblem(planChunks(size, 64 * MB))).toBeNull();
    }
  });
});

describe("mapTikTokError", () => {
  const cases: [string, PlatformError["type"]][] = [
    ["access_token_invalid", "AUTH_EXPIRED"],
    ["scope_not_authorized", "AUTH_EXPIRED"],
    ["auth_removed", "AUTH_EXPIRED"],
    ["invalid_grant", "AUTH_EXPIRED"],
    ["rate_limit_exceeded", "RATE_LIMITED"],
    ["spam_risk_too_many_posts", "RATE_LIMITED"],
    ["reached_active_user_cap", "RATE_LIMITED"],
    ["invalid_param", "INVALID_MEDIA"],
    ["privacy_level_option_mismatch", "INVALID_MEDIA"],
    ["unaudited_client_can_only_post_to_private_accounts", "INVALID_MEDIA"],
    ["file_format_check_failed", "INVALID_MEDIA"],
    ["duration_check_failed", "INVALID_MEDIA"],
    ["internal_error", "PLATFORM_DOWN"],
    ["internal", "PLATFORM_DOWN"],
    ["spam_risk_user_banned_from_posting", "UNKNOWN"],
    ["scope_permission_missed", "AUTH_EXPIRED"],
    ["invalid_params", "INVALID_MEDIA"],
    ["invalid_file_upload", "INVALID_MEDIA"],
    ["invalid_publish_id", "UNKNOWN"],
    ["token_not_authorized_for_specified_publish_id", "UNKNOWN"],
  ];
  it.each(cases)("%s -> %s", (code, type) => {
    const e = mapTikTokError(code);
    expect(e).toBeInstanceOf(PlatformError);
    expect(e.type).toBe(type);
    expect(e.platformCode).toBe(code);
  });

  it("invalid_params is final and says the upload request was rejected, not the settings", () => {
    const e = mapTikTokError("invalid_params", { httpStatus: 400, platformMessage: "The chunk size is invalid" });
    expect(e).toMatchObject({ type: "INVALID_MEDIA", retryable: false, platformCode: "invalid_params" });
    expect(e.message).toMatch(/rejected the upload request/);
    expect(e.message).toMatch(/won't be retried automatically/);
    expect(e.message).not.toMatch(/chunk/i); // TikTok's own wording stays in the logs
  });

  it("falls back on the HTTP status for unknown codes", () => {
    expect(mapTikTokError("weird", { httpStatus: 401 }).type).toBe("AUTH_EXPIRED");
    expect(mapTikTokError("weird", { httpStatus: 429, retryAfterSec: 30 })).toMatchObject({ type: "RATE_LIMITED", retryAfterSec: 30 });
    expect(mapTikTokError(undefined, { httpStatus: 503 }).type).toBe("PLATFORM_DOWN");
    expect(mapTikTokError("weird", { httpStatus: 400 }).type).toBe("UNKNOWN");
  });

  it("only RATE_LIMITED and PLATFORM_DOWN are retryable", () => {
    expect(mapTikTokError("rate_limit_exceeded").retryable).toBe(true);
    expect(mapTikTokError("internal_error").retryable).toBe(true);
    expect(mapTikTokError("access_token_invalid").retryable).toBe(false);
    expect(mapTikTokError("invalid_param").retryable).toBe(false);
  });
});

describe("mapTikTokError: codes and messages", () => {
  it("keeps TikTok's code, and the HTTP status when there is no code", () => {
    expect(mapTikTokError("some_new_code").platformCode).toBe("some_new_code");
    expect(mapTikTokError("some_new_code").type).toBe("UNKNOWN");
    expect(mapTikTokError(undefined, { httpStatus: 502 })).toMatchObject({ type: "PLATFORM_DOWN", platformCode: "http_502" });
    expect(mapTikTokError(undefined, { httpStatus: 401 })).toMatchObject({ type: "AUTH_EXPIRED", platformCode: "http_401" });
  });

  it("gives the requested cases a clear message", () => {
    expect(mapTikTokError("scope_not_authorized").message).toMatch(/permission to post.*Reconnect TikTok/);
    expect(mapTikTokError("unaudited_client_can_only_post_to_private_accounts").message).toMatch(/only accepts private posts.*Only me/);
    expect(mapTikTokError("invalid_file_upload").message).toMatch(/MP4 or MOV/);
    expect(mapTikTokError("access_token_invalid").message).toMatch(/expired.*Reconnect/);
    expect(mapTikTokError("rate_limit_exceeded", { retryAfterSec: 30 })).toMatchObject({ type: "RATE_LIMITED", retryAfterSec: 30, retryable: true });
  });

  it("keeps TikTok's message for logs, redacted and capped", () => {
    const fakeToken = "act.abcdefghijkl123"; // not a real token: checks that token-shaped text is redacted
    const e = mapTikTokError("access_token_invalid", { platformMessage: `bad token Bearer ${fakeToken} ${"x".repeat(400)}` });
    expect(e.platformMessage).toContain("[redacted]");
    expect(e.platformMessage).not.toContain(fakeToken);
    expect(e.platformMessage!.length).toBeLessThanOrEqual(300);
  });
});

describe("OAuth state and PKCE helpers", () => {
  it("creates unguessable states and stores only a hash", () => {
    const a = createState();
    expect(a).not.toBe(createState());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashState(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashState(a)).not.toContain(a);
  });

  it("makes RFC 7636 verifiers and a hex SHA-256 challenge", () => {
    const v = createCodeVerifier();
    expect(v).toMatch(/^[A-Za-z0-9\-._~]{64}$/);
    expect(codeChallenge("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("mock TikTok client", () => {
  const api = createMockTikTokApi();

  it("sends the browser to the local fake consent page, never to TikTok", () => {
    const url = api.authorizeUrl({ state: "s1" });
    expect(url.startsWith("/mock/tiktok/authorize?")).toBe(true);
    expect(new URLSearchParams(url.split("?")[1]).get("state")).toBe("s1");
  });

  it("exchanges only mock codes, for mock_creator", async () => {
    const t = await api.exchangeCode({ code: "mock_code_abc" });
    expect(t.accessToken).toMatch(/^mock_access_/);
    expect(t.expiresAt.getTime() - Date.now()).toBeGreaterThan(3600_000);
    expect((await api.userInfo(t.accessToken)).displayName).toBe("mock_creator");
    await expect(api.exchangeCode({ code: "real_code" })).rejects.toMatchObject({ type: "AUTH_EXPIRED" });
  });

  it("rotates the refresh token, and refuses a revoked one", async () => {
    const t = await api.refresh("mock_refresh_seed");
    expect(t.refreshToken).not.toBe("mock_refresh_seed");
    await expect(api.refresh(MOCK_REVOKED_REFRESH_TOKEN)).rejects.toMatchObject({ type: "AUTH_EXPIRED" });
  });

  it("returns the creator settings the composer needs (stitch disabled, three privacy options)", async () => {
    const c = await api.creatorInfo("t");
    expect(c.privacyLevelOptions).toEqual(["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"]);
    expect(c).toMatchObject({ nickname: "mock_creator", stitchDisabled: true, commentDisabled: false, canPostNow: true });
  });

  it("refuses an invalid chunk plan at init, like TikTok", async () => {
    const post = { title: "t", privacyLevel: "SELF_ONLY", disableComment: true, disableDuet: true, disableStitch: true, brandContentToggle: false, brandOrganicToggle: false };
    const bad = { videoSize: 17 * MB, chunkSize: 10 * MB, totalChunkCount: 1, chunks: [{ start: 0, end: 17 * MB - 1 }] };
    await expect(api.initFileUpload("t", post, bad)).rejects.toMatchObject({ type: "INVALID_MEDIA", platformCode: "invalid_params" });
    await expect(api.initFileUpload("t", post, planChunks(17 * MB))).resolves.toMatchObject({ uploadUrl: expect.any(String) });
  });

  it("goes through init -> chunks -> PUBLISH_COMPLETE", async () => {
    const plan = planChunks(25 * MB);
    const post = { title: "t", privacyLevel: "SELF_ONLY", disableComment: true, disableDuet: true, disableStitch: true, brandContentToggle: false, brandOrganicToggle: false };
    const { publishId, uploadUrl } = await api.initFileUpload("t", post, plan);
    expect((await api.fetchStatus("t", publishId)).status).toBe("PROCESSING_UPLOAD");
    const results = [];
    for (const c of plan.chunks) {
      results.push(await api.putChunk(uploadUrl, { ...c, total: plan.videoSize, body: new Uint8Array(0), contentType: "video/mp4" }));
    }
    expect(results).toEqual(["partial", "complete"]);
    expect((await api.fetchStatus("t", publishId)).status).toBe("PUBLISH_COMPLETE");
  });
});

describe("real TikTok client (faked fetch, no network)", () => {
  const cfg = { clientKey: "ck", clientSecret: "cs", redirectUri: "https://vywal.example/api/oauth/tiktok/callback" };
  type Call = { url: string; init: RequestInit };
  function fakeFetch(responses: { status?: number; body?: unknown; text?: string; headers?: Record<string, string> }[]) {
    const calls: Call[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      const r = responses.shift() ?? { status: 500 };
      const text = r.text ?? (r.body === undefined ? "" : JSON.stringify(r.body));
      return new Response(text, { status: r.status ?? 200, headers: r.headers });
    }) as unknown as typeof fetch;
    return { f, calls };
  }

  it("an Open API error keeps TikTok's code, message and log_id", async () => {
    const { f } = fakeFetch([
      {
        status: 401,
        body: {
          data: {},
          error: { code: "scope_not_authorized", message: "The user did not authorize the scope required.", log_id: "202612251304ABC" },
        },
      },
    ]);
    const err = await createRealTikTokApi({ ...cfg, usePkce: false, fetch: f }).creatorInfo("act.tok").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlatformError);
    expect(err).toMatchObject({
      type: "AUTH_EXPIRED",
      platformCode: "scope_not_authorized",
      platformMessage: "The user did not authorize the scope required. | log_id 202612251304ABC",
    });
  });

  it("an OAuth error keeps error and error_description", async () => {
    const { f } = fakeFetch([{ status: 400, body: { error: "invalid_grant", error_description: "Refresh token is invalid or expired.", log_id: "L1" } }]);
    const err = await createRealTikTokApi({ ...cfg, usePkce: false, fetch: f }).refresh("rft.old").catch((e: unknown) => e);
    expect(err).toMatchObject({ type: "AUTH_EXPIRED", platformCode: "invalid_grant", platformMessage: "Refresh token is invalid or expired. | log_id L1" });
  });

  it("a body that isn't JSON is a PlatformError with a code, not a SyntaxError", async () => {
    const api = (responses: Parameters<typeof fakeFetch>[0]) => createRealTikTokApi({ ...cfg, usePkce: false, fetch: fakeFetch(responses).f });
    await expect(api([{ status: 502, text: "<html>Bad Gateway</html>" }]).creatorInfo("act.tok")).rejects.toMatchObject({
      type: "PLATFORM_DOWN",
      platformCode: "http_502",
    });
    await expect(api([{ status: 200, text: "<html>oops</html>" }]).creatorInfo("act.tok")).rejects.toMatchObject({
      type: "PLATFORM_DOWN",
      platformCode: "invalid_response",
    });
    await expect(api([{ status: 200, text: "not json" }]).refresh("rft.old")).rejects.toMatchObject({ platformCode: "invalid_response" });
  });

  it("queries public video counts with video.list", async () => {
    const { f, calls } = fakeFetch([
      {
        body: {
          data: { videos: [{ id: "7300000000000000001", view_count: 1200, like_count: 80, comment_count: 4, share_count: 3 }] },
          error: { code: "ok" },
        },
      },
    ]);
    const stats = await createRealTikTokApi({ ...cfg, usePkce: false, fetch: f }).queryVideos("tok", ["7300000000000000001"]);
    expect(stats.get("7300000000000000001")).toEqual({ views: 1200, likes: 80, comments: 4, shares: 3 });
    expect(calls[0]!.url).toBe(
      "https://open.tiktokapis.com/v2/video/query/?fields=id,view_count,like_count,comment_count,share_count",
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ filters: { video_ids: ["7300000000000000001"] } });
  });

  it("builds the authorize URL; PKCE only with TIKTOK_USE_PKCE", () => {
    const off = new URL(createRealTikTokApi({ ...cfg, usePkce: false }).authorizeUrl({ state: "s", codeChallenge: "c" }));
    expect(off.origin + off.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(Object.fromEntries(off.searchParams)).toEqual({
      client_key: "ck",
      scope: "user.info.basic,video.publish",
      response_type: "code",
      redirect_uri: cfg.redirectUri,
      state: "s",
    });
    const on = new URL(createRealTikTokApi({ ...cfg, usePkce: true }).authorizeUrl({ state: "s", codeChallenge: "c" }));
    expect(on.searchParams.get("code_challenge")).toBe("c");
    expect(on.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("exchanges the code with a form post and maps the token response", async () => {
    const { f, calls } = fakeFetch([
      { body: { access_token: "at", refresh_token: "rt", expires_in: 7200, refresh_expires_in: 15552000, open_id: "oid", scope: "user.info.basic,video.publish" } },
    ]);
    const t = await createRealTikTokApi({ ...cfg, usePkce: true, fetch: f }).exchangeCode({ code: "c", codeVerifier: "v" });
    expect(t).toMatchObject({ accessToken: "at", refreshToken: "rt", openId: "oid" });
    expect(calls[0]!.url).toBe("https://open.tiktokapis.com/v2/oauth/token/");
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code_verifier")).toBe("v");
  });

  it("maps OAuth errors and open-API error envelopes to PlatformError", async () => {
    const { f } = fakeFetch([
      { status: 400, body: { error: "invalid_grant", error_description: "x", log_id: "l" } },
      { status: 401, body: { data: {}, error: { code: "access_token_invalid", message: "m", log_id: "l" } } },
      { status: 429, body: { error: { code: "rate_limit_exceeded" } }, headers: { "retry-after": "60" } },
    ]);
    const api = createRealTikTokApi({ ...cfg, usePkce: false, fetch: f });
    await expect(api.refresh("rt")).rejects.toMatchObject({ type: "AUTH_EXPIRED", platformCode: "invalid_grant" });
    await expect(api.creatorInfo("at")).rejects.toMatchObject({ type: "AUTH_EXPIRED" });
    await expect(api.creatorInfo("at")).rejects.toMatchObject({ type: "RATE_LIMITED", retryAfterSec: 60 });
  });

  it("treats a network failure as PLATFORM_DOWN", async () => {
    const f = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(createRealTikTokApi({ ...cfg, usePkce: false, fetch: f }).creatorInfo("at")).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
  });

  it("PUTs chunks with Content-Range; 206 is partial, 201 complete", async () => {
    const { f, calls } = fakeFetch([{ status: 206 }, { status: 201 }, { status: 403 }]);
    const api = createRealTikTokApi({ ...cfg, usePkce: false, fetch: f });
    const body = new Uint8Array(4);
    expect(await api.putChunk("https://up", { start: 0, end: 3, total: 8, body, contentType: "video/mp4" })).toBe("partial");
    expect(await api.putChunk("https://up", { start: 4, end: 7, total: 8, body, contentType: "video/mp4" })).toBe("complete");
    expect((calls[1]!.init.headers as Record<string, string>)["Content-Range"]).toBe("bytes 4-7/8");
    await expect(api.putChunk("https://up", { start: 0, end: 3, total: 8, body, contentType: "video/mp4" })).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
  });

  it("declares the plan at init and sends each chunk's exact Content-Range and Content-Length", async () => {
    const size = 17_735_495;
    const plan = planChunks(size);
    const { f, calls } = fakeFetch([
      { body: { data: { publish_id: "p1", upload_url: "https://up" }, error: { code: "ok" } } },
      { status: 206 },
      { status: 201 },
    ]);
    const api = createRealTikTokApi({ ...cfg, usePkce: false, fetch: f });
    const post = { title: "t", privacyLevel: "SELF_ONLY", disableComment: true, disableDuet: true, disableStitch: true, brandContentToggle: false, brandOrganicToggle: false };
    await api.initFileUpload("at", post, plan);
    expect(JSON.parse(String(calls[0]!.init.body)).source_info).toEqual({
      source: "FILE_UPLOAD",
      video_size: size,
      chunk_size: 8_867_747,
      total_chunk_count: 2,
    });
    for (const c of plan.chunks) {
      const body = new Uint8Array(c.end - c.start + 1);
      await api.putChunk("https://up", { ...c, total: size, body, contentType: "video/mp4" });
    }
    const headers = calls.slice(1).map((c) => c.init.headers as Record<string, string>);
    expect(headers.map((h) => [h["Content-Range"], h["Content-Length"]])).toEqual([
      [`bytes 0-8867746/${size}`, "8867747"],
      [`bytes 8867747-17735494/${size}`, "8867748"],
    ]);
  });

  it("keeps int64 public post ids exact", () => {
    const j = parseTikTokJson('{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000123]}}');
    expect((j.data as { publicaly_available_post_id: string[] }).publicaly_available_post_id).toEqual(["7300000000000000123"]);
  });
});

describe("TikTok driver selection", () => {
  it("needs the key, secret and an https redirect URI for the real driver", () => {
    expect(() => tikTokConfigFromEnv({})).toThrow(/TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI/);
    expect(() =>
      tikTokConfigFromEnv({ TIKTOK_CLIENT_KEY: "k", TIKTOK_CLIENT_SECRET: "s", TIKTOK_REDIRECT_URI: "http://localhost:3000/cb" }),
    ).toThrow(/https/);
    expect(
      tikTokConfigFromEnv({ TIKTOK_CLIENT_KEY: "k", TIKTOK_CLIENT_SECRET: "s", TIKTOK_REDIRECT_URI: "https://x/cb", TIKTOK_USE_PKCE: "true" }).usePkce,
    ).toBe(true);
  });

  it("uses the mock with PLATFORM_DRIVER=mock and refuses it in production", () => {
    expect(getTikTokApi({ PLATFORM_DRIVER: "mock" }).driver).toBe("mock");
    expect(() => getTikTokApi({ PLATFORM_DRIVER: "mock", NODE_ENV: "production" })).toThrow(/production/);
  });
});
