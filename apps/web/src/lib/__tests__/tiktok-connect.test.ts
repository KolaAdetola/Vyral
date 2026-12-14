/**
 * The connect flow end to end against an in-memory, workspace-scoped stand-in for workspaceDb and
 * the mock TikTok driver: start -> callback -> account stored with ENCRYPTED tokens. The callback
 * code is the same for the real driver.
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

const { completeTikTokConnect, ConnectError, startTikTokConnect } = await import("../tiktok-connect");
const { disconnectAccount } = await import("../accounts");

const ctxA = { userId: "user_a", workspaceId: "ws_a", role: "ADMIN" as const };
const ctxB = { userId: "user_b", workspaceId: "ws_b", role: "ADMIN" as const };

async function consentCode(url: string) {
  // What the mock consent page does on "Authorize".
  expect(url.startsWith("/mock/tiktok/authorize?")).toBe(true);
  return "mock_code_test";
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
});

describe("TikTok connect flow (mock driver, same code path as real)", () => {
  it("stores only the state hash and an encrypted verifier", async () => {
    const { state } = await startTikTokConnect(ctxA);
    const row = tables.OAuthState![0]!;
    expect(row.stateHash).not.toBe(state);
    expect(row.encryptedCodeVerifier).toMatch(/^v1:/);
    expect(row).toMatchObject({ workspaceId: "ws_a", userId: "user_a", platform: "TIKTOK" });
  });

  it("connects mock_creator with encrypted tokens and avatar", async () => {
    const { state, url } = await startTikTokConnect(ctxA);
    const code = await consentCode(url);
    const id = await completeTikTokConnect(ctxA, { code, state, cookieState: state, error: null });
    const acc = tables.SocialAccount!.find((a) => a.id === id)!;
    expect(acc).toMatchObject({ workspaceId: "ws_a", platform: "TIKTOK", displayName: "mock_creator", avatarUrl: "/brand/mock-avatar.svg", status: "ACTIVE" });
    expect(acc.encryptedAccessToken).toMatch(/^v1:/);
    expect(acc.encryptedAccessToken).not.toContain("mock_access_");
    expect(acc.encryptedRefreshToken).toMatch(/^v1:/);
  });

  it("the state is single use", async () => {
    const { state } = await startTikTokConnect(ctxA);
    await completeTikTokConnect(ctxA, { code: "mock_code_1", state, cookieState: state, error: null });
    await expect(completeTikTokConnect(ctxA, { code: "mock_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "used" });
  });

  it("a state started in workspace A can't be completed in workspace B", async () => {
    const { state } = await startTikTokConnect(ctxA);
    await expect(completeTikTokConnect(ctxB, { code: "mock_code_1", state, cookieState: state, error: null })).rejects.toMatchObject({ code: "unknown" });
    expect(tables.SocialAccount ?? []).toHaveLength(0);
  });

  it("rejects a state without the matching browser cookie", async () => {
    const { state } = await startTikTokConnect(ctxA);
    await expect(completeTikTokConnect(ctxA, { code: "mock_code_1", state, cookieState: "other", error: null })).rejects.toBeInstanceOf(ConnectError);
  });

  it("Cancel on the consent page stores nothing and burns the state", async () => {
    const { state } = await startTikTokConnect(ctxA);
    await expect(completeTikTokConnect(ctxA, { code: null, state, cookieState: state, error: "access_denied" })).rejects.toMatchObject({ code: "denied" });
    expect(tables.SocialAccount ?? []).toHaveLength(0);
    expect(tables.OAuthState![0]!.consumedAt).toBeInstanceOf(Date);
  });

  it("disconnect deletes the tokens and marks the account DISCONNECTED; other workspaces can't", async () => {
    const { state } = await startTikTokConnect(ctxA);
    const id = await completeTikTokConnect(ctxA, { code: "mock_code_1", state, cookieState: state, error: null });
    expect(await disconnectAccount(ctxB, id)).toBe(false);
    expect(await disconnectAccount(ctxA, id)).toBe(true);
    expect(tables.SocialAccount![0]).toMatchObject({ status: "DISCONNECTED", encryptedAccessToken: "", encryptedRefreshToken: null });
  });
});

const { freshTikTokCredentials } = await import("../tiktok-session");
const { encryptToken, decryptToken } = await import("@vywal/db");

describe("freshTikTokCredentials (token refresh)", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const seed = (over: Row) => {
    const row = {
      id: "acc1",
      workspaceId: "ws_a",
      platform: "TIKTOK",
      status: "ACTIVE",
      encryptedAccessToken: encryptToken("mock_access_old"),
      encryptedRefreshToken: encryptToken("mock_refresh_old"),
      tokenExpiresAt: new Date(now.getTime() + 3600_000),
      ...over,
    };
    (tables.SocialAccount ??= []).push(row);
    return row;
  };

  it("uses the stored token while it has more than 5 minutes left", async () => {
    seed({});
    expect((await freshTikTokCredentials(ctxA, "acc1", now))!.accessToken).toBe("mock_access_old");
  });

  it("refreshes near expiry and stores the ROTATED refresh token", async () => {
    const row = seed({ tokenExpiresAt: new Date(now.getTime() + 60_000) });
    const creds = await freshTikTokCredentials(ctxA, "acc1", now);
    expect(creds!.accessToken).not.toBe("mock_access_old");
    expect(decryptToken(row.encryptedRefreshToken)).not.toBe("mock_refresh_old");
    expect(decryptToken(row.encryptedAccessToken)).toBe(creds!.accessToken);
  });

  it("marks the account EXPIRED when TikTok refuses the refresh (UI shows Reconnect)", async () => {
    const row = seed({ tokenExpiresAt: new Date(now.getTime() - 1), encryptedRefreshToken: encryptToken("mock_refresh_revoked") });
    await expect(freshTikTokCredentials(ctxA, "acc1", now)).rejects.toMatchObject({ type: "AUTH_EXPIRED" });
    expect(row.status).toBe("EXPIRED");
  });

  it("can't load another workspace's account", async () => {
    seed({});
    expect(await freshTikTokCredentials(ctxB, "acc1", now)).toBeNull();
  });
});
