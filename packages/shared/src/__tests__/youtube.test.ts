import { describe, expect, it, vi } from "vitest";
import {
  createMockYouTubeApi,
  createRealYouTubeApi,
  hasUploadScope,
  MOCK_YOUTUBE_NO_CHANNEL_CODE,
  MOCK_YOUTUBE_NO_UPLOAD_CODE,
  s256Challenge,
  YOUTUBE_SCOPES,
  youTubeConfigFromEnv,
} from "../server";

const cfg = { clientId: "cid", clientSecret: "secret", redirectUri: "https://vywal.app/api/oauth/youtube/callback" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("real YouTube connect driver", () => {
  it("asks for offline YouTube scopes only, with PKCE S256 and forced consent", () => {
    const url = new URL(createRealYouTubeApi(cfg).authorizeUrl({ state: "st", codeChallenge: "ch" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const q = url.searchParams;
    expect(q.get("scope")!.split(" ")).toEqual([...YOUTUBE_SCOPES]);
    // Never the sign-in scopes (CLAUDE.md rule 3).
    expect(q.get("scope")).not.toMatch(/openid|email|profile/);
    expect(q.get("include_granted_scopes")).toBeNull();
    expect(Object.fromEntries(q)).toMatchObject({
      client_id: "cid",
      redirect_uri: cfg.redirectUri,
      access_type: "offline",
      prompt: "consent",
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
    });
  });

  it("exchanges the code with the verifier and secret", async () => {
    const fetch = vi.fn(async () => json({ access_token: "at", refresh_token: "rt", expires_in: 3599, scope: YOUTUBE_SCOPES.join(" ") }));
    const tokens = await createRealYouTubeApi({ ...cfg, fetch }).exchangeCode({ code: "c", codeVerifier: "v" });
    expect(tokens).toMatchObject({ accessToken: "at", refreshToken: "rt" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(init.body as URLSearchParams)).toMatchObject({
      code: "c",
      code_verifier: "v",
      client_secret: "secret",
      grant_type: "authorization_code",
    });
  });

  it("maps a refused code to AUTH_EXPIRED without leaking the body", async () => {
    const fetch = vi.fn(async () => json({ error: "invalid_grant", error_description: "secret detail" }, 400));
    const err = await createRealYouTubeApi({ ...cfg, fetch }).exchangeCode({ code: "c", codeVerifier: "v" }).catch((e) => e);
    expect(err.type).toBe("AUTH_EXPIRED");
    expect(JSON.stringify(err)).not.toContain("secret detail");
  });

  it("reads the channel, or null when the account has none", async () => {
    const yes = vi.fn(async () =>
      json({ items: [{ id: "UC1", snippet: { title: "Kola", thumbnails: { default: { url: "d" }, medium: { url: "m" } } } }] }),
    );
    expect(await createRealYouTubeApi({ ...cfg, fetch: yes }).channel("at")).toEqual({ channelId: "UC1", title: "Kola", avatarUrl: "m" });
    const none = vi.fn(async () => json({ items: [] }));
    expect(await createRealYouTubeApi({ ...cfg, fetch: none }).channel("at")).toBeNull();
  });

  it("treats an already-invalid token as revoked", async () => {
    const fetch = vi.fn(async () => json({ error: "invalid_token" }, 400));
    await expect(createRealYouTubeApi({ ...cfg, fetch }).revoke("rt")).resolves.toBeUndefined();
  });

  it("turns a network failure into PLATFORM_DOWN", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(createRealYouTubeApi({ ...cfg, fetch }).channel("at")).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
  });
});

describe("YouTube config and helpers", () => {
  const env = { YOUTUBE_CLIENT_ID: "a", YOUTUBE_CLIENT_SECRET: "b" };
  it("allows http only for localhost", () => {
    expect(youTubeConfigFromEnv({ ...env, YOUTUBE_REDIRECT_URI: "http://localhost:3000/api/oauth/youtube/callback" }).clientId).toBe("a");
    expect(() => youTubeConfigFromEnv({ ...env, YOUTUBE_REDIRECT_URI: "http://vywal.app/cb" })).toThrow(/https/);
    expect(() => youTubeConfigFromEnv({ YOUTUBE_CLIENT_ID: "a" })).toThrow(/YOUTUBE_CLIENT_SECRET, YOUTUBE_REDIRECT_URI/);
  });

  it("checks the upload scope was granted", () => {
    expect(hasUploadScope(YOUTUBE_SCOPES.join(" "))).toBe(true);
    expect(hasUploadScope(YOUTUBE_SCOPES[1])).toBe(false);
  });

  it("makes an RFC 7636 S256 challenge (unpadded base64url SHA-256)", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r7wW1gFrtWVTpQ";
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const expected = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(s256Challenge(verifier)).toBe(expected);
    expect(s256Challenge(verifier)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("mock YouTube connect driver", () => {
  it("connects Mock Channel, and can simulate no channel or an unticked upload scope", async () => {
    const api = createMockYouTubeApi();
    expect(api.authorizeUrl({ state: "s", codeChallenge: "c" })).toMatch(/^\/mock\/youtube\/authorize\?/);
    const ok = await api.exchangeCode({ code: "mock_yt_code_x", codeVerifier: "v" });
    expect(hasUploadScope(ok.scope)).toBe(true);
    expect((await api.channel(ok.accessToken))?.title).toBe("Mock Channel");
    const none = await api.exchangeCode({ code: MOCK_YOUTUBE_NO_CHANNEL_CODE, codeVerifier: "v" });
    expect(await api.channel(none.accessToken)).toBeNull();
    const partial = await api.exchangeCode({ code: MOCK_YOUTUBE_NO_UPLOAD_CODE, codeVerifier: "v" });
    expect(hasUploadScope(partial.scope)).toBe(false);
    await expect(api.exchangeCode({ code: "mock_code_tiktok", codeVerifier: "v" })).rejects.toMatchObject({ type: "AUTH_EXPIRED" });
  });
});
