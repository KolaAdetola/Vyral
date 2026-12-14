/**
 * YouTube connect end to end against an in-memory, workspace-scoped stand-in for workspaceDb and
 * the mock driver: start -> callback -> channel stored with ENCRYPTED tokens. The callback code is
 * the same for the real driver. Includes the workspace-isolation cases (CLAUDE.md rule 1).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any -- hand-rolled Prisma stand-in */
type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([k, v]) => {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("lt" in v) return row[k] < v.lt;
      if ("not" in v) return row[k] !== v.not;
      // compound unique key
      return Object.entries(v).every(([kk, vv]) => row[kk] === vv);
    }
    return v === null ? row[k] == null : row[k] === v;
  });

function model(name: string, workspaceId: string) {
  const t = (tables[name] ??= []);
  const scoped = (where: Row = {}) => ({ ...where, workspaceId });
  return {
    create: async ({ data }: any) => {
      const row = { id: `${name}_${t.length + 1}`, consumedAt: null, ...data, workspaceId };
      t.push(row);
      return row;
    },
    findUnique: async ({ where }: any) => t.find((r) => matches(r, scoped(where))) ?? null,
    deleteMany: async ({ where }: any) => {
      const keep = t.filter((r) => !matches(r, scoped(where)));
      const count = t.length - keep.length;
      t.splice(0, t.length, ...keep);
      return { count };
    },
    updateMany: async ({ where, data }: any) => {
      const hit = t.filter((r) => matches(r, scoped(where)));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    },
    update: async ({ where, data }: any) => {
      const r = t.find((x) => matches(x, scoped(where)));
      if (!r) throw new Error("not found");
      return Object.assign(r, data);
    },
    upsert: async ({ where, update, create, select }: any) => {
      const existing = t.find((r) => matches(r, scoped(where)));
      const row = existing ? Object.assign(existing, update) : { id: `${name}_${t.length + 1}`, ...create, workspaceId };
      if (!existing) t.push(row);
      return select ? { id: row.id } : row;
    },
  };
}

vi.mock("@vywal/db", async (importActual) => {
  const actual = await importActual<typeof import("@vywal/db")>();
  return {
    encryptToken: actual.encryptToken,
    decryptToken: actual.decryptToken,
    workspaceDb: (workspaceId: string) => ({
      oAuthState: model("OAuthState", workspaceId),
      socialAccount: model("SocialAccount", workspaceId),
    }),
  };
});

process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.PLATFORM_DRIVER = "mock";

const { completeYouTubeConnect, startYouTubeConnect } = await import("../youtube-connect");
const { disconnectAccount } = await import("../accounts");
const { getYouTubeApi, MOCK_YOUTUBE_NO_CHANNEL_CODE, MOCK_YOUTUBE_NO_UPLOAD_CODE } = await import("@vywal/shared/server");
const { decryptToken } = await import("@vywal/db");

const ctxA = { userId: "user_a", workspaceId: "ws_a", role: "ADMIN" as const };
const ctxB = { userId: "user_b", workspaceId: "ws_b", role: "ADMIN" as const };
const ctxA2 = { userId: "user_a2", workspaceId: "ws_a", role: "ADMIN" as const };

async function connect(ctx = ctxA, code = "mock_yt_code_ok") {
  const { state, url } = await startYouTubeConnect(ctx);
  expect(url.startsWith("/mock/youtube/authorize?")).toBe(true);
  return completeYouTubeConnect(ctx, { code, state, cookieState: state, error: null });
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  vi.restoreAllMocks();
});

describe("YouTube connect flow (mock driver, same code path as real)", () => {
  it("stores only the state hash and an encrypted verifier, tagged YOUTUBE", async () => {
    const { state, url } = await startYouTubeConnect(ctxA);
    const row = tables.OAuthState![0]!;
    expect(row).toMatchObject({ workspaceId: "ws_a", userId: "user_a", platform: "YOUTUBE" });
    expect(row.stateHash).not.toBe(state);
    expect(row.encryptedCodeVerifier).toMatch(/^v1:/);
    expect(new URL(url, "http://x").searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("connects the channel with encrypted tokens, name and picture", async () => {
    const id = await connect();
    const acc = tables.SocialAccount!.find((a) => a.id === id)!;
    expect(acc).toMatchObject({
      workspaceId: "ws_a",
      platform: "YOUTUBE",
      externalAccountId: "UCmock_channel_0001",
      displayName: "Mock Channel",
      avatarUrl: "/brand/mock-avatar.svg",
      status: "ACTIVE",
    });
    expect(acc.encryptedAccessToken).toMatch(/^v1:/);
    expect(acc.encryptedAccessToken).not.toContain("mock_yt_access_");
    expect(decryptToken(acc.encryptedRefreshToken)).toMatch(/^mock_yt_refresh_/);
    expect(acc.scopes).toContain("https://www.googleapis.com/auth/youtube.upload");
  });

  it("reconnecting the same channel updates it instead of adding a second one", async () => {
    const first = await connect();
    tables.SocialAccount![0]!.status = "EXPIRED";
    const second = await connect();
    expect(second).toBe(first);
    expect(tables.SocialAccount).toHaveLength(1);
    expect(tables.SocialAccount![0]!.status).toBe("ACTIVE");
  });

  it("keeps the stored refresh token when Google doesn't send a new one", async () => {
    await connect();
    const before = tables.SocialAccount![0]!.encryptedRefreshToken;
    const api = getYouTubeApi();
    const real = api.exchangeCode.bind(api);
    vi.spyOn(api, "exchangeCode").mockImplementationOnce(async (p) => ({ ...(await real(p)), refreshToken: undefined }));
    await connect();
    expect(tables.SocialAccount![0]!.encryptedRefreshToken).toBe(before);
  });

  it("refuses a grant without the upload permission, and revokes it", async () => {
    const revoke = vi.spyOn(getYouTubeApi(), "revoke");
    await expect(connect(ctxA, MOCK_YOUTUBE_NO_UPLOAD_CODE)).rejects.toMatchObject({ code: "scope" });
    expect(revoke).toHaveBeenCalledOnce();
    expect(tables.SocialAccount ?? []).toHaveLength(0);
  });

  it("refuses a Google account with no channel, and revokes it", async () => {
    const revoke = vi.spyOn(getYouTubeApi(), "revoke");
    await expect(connect(ctxA, MOCK_YOUTUBE_NO_CHANNEL_CODE)).rejects.toMatchObject({ code: "no_channel" });
    expect(revoke).toHaveBeenCalledOnce();
    expect(tables.SocialAccount ?? []).toHaveLength(0);
  });

  it("a refused code is reported as exchange", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(connect(ctxA, "not_a_mock_code")).rejects.toMatchObject({ code: "exchange" });
  });

  it("Cancel on the consent page stores nothing and burns the state", async () => {
    const { state } = await startYouTubeConnect(ctxA);
    await expect(completeYouTubeConnect(ctxA, { code: null, state, cookieState: state, error: "access_denied" })).rejects.toMatchObject({ code: "denied" });
    expect(tables.SocialAccount ?? []).toHaveLength(0);
    expect(tables.OAuthState![0]!.consumedAt).toBeInstanceOf(Date);
  });

  it("the state is single use and needs this browser's cookie", async () => {
    const { state } = await startYouTubeConnect(ctxA);
    await expect(completeYouTubeConnect(ctxA, { code: "mock_yt_code_1", state, cookieState: "other", error: null })).rejects.toMatchObject({ code: "cookie_mismatch" });
    await completeYouTubeConnect(ctxA, { code: "mock_yt_code_1", state, cookieState: state, error: null });
    await expect(completeYouTubeConnect(ctxA, { code: "mock_yt_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "used" });
  });

  it("a TikTok state can't complete a YouTube connect", async () => {
    const { startTikTokConnect } = await import("../tiktok-connect");
    const { state } = await startTikTokConnect(ctxA);
    await expect(completeYouTubeConnect(ctxA, { code: "mock_yt_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "wrong_platform" });
  });
});

describe("YouTube connect: workspace isolation", () => {
  it("a state started in workspace A can't be completed from workspace B", async () => {
    const { state } = await startYouTubeConnect(ctxA);
    await expect(completeYouTubeConnect(ctxB, { code: "mock_yt_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "unknown" });
    expect(tables.SocialAccount ?? []).toHaveLength(0);
  });

  it("a state started by one member can't be completed by another member of the same workspace", async () => {
    const { state } = await startYouTubeConnect(ctxA);
    await expect(completeYouTubeConnect(ctxA2, { code: "mock_yt_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "wrong_user" });
  });

  it("the same channel connected in A and B is two separate accounts", async () => {
    const a = await connect(ctxA);
    const b = await connect(ctxB);
    expect(a).not.toBe(b);
    expect(tables.SocialAccount!.map((r) => r.workspaceId).sort()).toEqual(["ws_a", "ws_b"]);
  });

  it("disconnect revokes the refresh token and deletes the tokens; workspace B can't disconnect A's channel", async () => {
    const id = await connect(ctxA);
    const refresh = decryptToken(tables.SocialAccount![0]!.encryptedRefreshToken);
    const revoke = vi.spyOn(getYouTubeApi(), "revoke");
    expect(await disconnectAccount(ctxB, id)).toBe(false);
    expect(revoke).not.toHaveBeenCalled();
    expect(await disconnectAccount(ctxA, id)).toBe(true);
    expect(revoke).toHaveBeenCalledWith(refresh);
    expect(tables.SocialAccount![0]).toMatchObject({ status: "DISCONNECTED", encryptedAccessToken: "", encryptedRefreshToken: null });
  });

  it("disconnect still clears the tokens when Google's revoke fails", async () => {
    const id = await connect(ctxA);
    vi.spyOn(getYouTubeApi(), "revoke").mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await disconnectAccount(ctxA, id)).toBe(true);
    expect(tables.SocialAccount![0]!.status).toBe("DISCONNECTED");
  });
});
