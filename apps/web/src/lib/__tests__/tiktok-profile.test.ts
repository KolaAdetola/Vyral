/**
 * TikTok profile refresh: stale names and avatars are re-read from TikTok, fresh ones are left alone,
 * failures never throw or log the avatar URL, and one workspace's refresh never touches another's.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any -- hand-rolled, workspace-scoped Prisma stand-in */
type Row = Record<string, any>;
const accounts: Row[] = [];
const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => row[k] === v);

vi.mock("@vywal/db", () => ({
  workspaceDb: (workspaceId: string) => ({
    socialAccount: {
      findMany: async ({ where }: any) => accounts.filter((r) => matches(r, { ...where, workspaceId })),
      update: async ({ where, data }: any) => {
        const r = accounts.find((x) => matches(x, { ...where, workspaceId }));
        if (!r) throw new Error("not found");
        return Object.assign(r, data);
      },
    },
  }),
}));

const { profileIsStale, refreshStaleTikTokProfiles, signedUrlExpiry, PROFILE_MAX_AGE_MS } = await import("../tiktok-profile");

const NOW = new Date("2026-12-25T12:00:00Z");
const HOUR = 3600_000;
const ctxA = { userId: "user_a", workspaceId: "ws_a", role: "ADMIN" as const };
const signed = (expires: Date) =>
  `https://p16-common-sign.tiktokcdn.com/avatar.jpeg?x-expires=${Math.floor(expires.getTime() / 1000)}&x-signature=abc`;

function account(over: Row = {}): Row {
  return {
    id: `acc_${accounts.length + 1}`,
    workspaceId: "ws_a",
    platform: "TIKTOK",
    status: "ACTIVE",
    displayName: "Old name",
    avatarUrl: signed(new Date(NOW.getTime() + 48 * HOUR)),
    profileRefreshedAt: new Date(NOW.getTime() - 25 * HOUR),
    ...over,
  };
}

const freshUser = { openId: "open_1", displayName: "New name", avatarUrl: signed(new Date(NOW.getTime() + 72 * HOUR)) };

function deps(over: Partial<{ accessToken: any; userInfo: any }> = {}) {
  return {
    accessToken: vi.fn(async () => "act.fake-for-tests"),
    userInfo: vi.fn(async () => freshUser),
    ...over,
  };
}

beforeEach(() => {
  accounts.splice(0);
  vi.restoreAllMocks();
});

describe("signedUrlExpiry", () => {
  it("reads TikTok's x-expires (seconds)", () => {
    expect(signedUrlExpiry(signed(NOW))?.toISOString()).toBe(NOW.toISOString());
  });
  it("is null for URLs without it, relative paths and junk", () => {
    expect(signedUrlExpiry("https://yt3.ggpht.com/abc=s88")).toBeNull();
    expect(signedUrlExpiry("/brand/mock-avatar.svg")).toBeNull();
    expect(signedUrlExpiry(null)).toBeNull();
    expect(signedUrlExpiry("https://x.test/a?x-expires=soon")).toBeNull();
  });
});

describe("profileIsStale", () => {
  const fresh = { profileRefreshedAt: new Date(NOW.getTime() - HOUR), avatarUrl: signed(new Date(NOW.getTime() + HOUR)) };
  it("is fresh under 24 hours with an unexpired avatar", () => {
    expect(profileIsStale(fresh, NOW)).toBe(false);
  });
  it("is stale when never refreshed, or 24 hours or more ago", () => {
    expect(profileIsStale({ ...fresh, profileRefreshedAt: null }, NOW)).toBe(true);
    expect(profileIsStale({ ...fresh, profileRefreshedAt: new Date(NOW.getTime() - PROFILE_MAX_AGE_MS) }, NOW)).toBe(true);
  });
  it("is stale when the signed avatar URL has already expired, however recent the refresh", () => {
    expect(profileIsStale({ ...fresh, avatarUrl: signed(new Date(NOW.getTime() - 1000)) }, NOW)).toBe(true);
  });
});

describe("refreshStaleTikTokProfiles", () => {
  it("re-reads a stale account's nickname and avatar and stamps the time", async () => {
    accounts.push(account());
    const d = deps();
    expect(await refreshStaleTikTokProfiles(ctxA, d, NOW)).toBe(1);
    expect(accounts[0]).toMatchObject({ displayName: "New name", avatarUrl: freshUser.avatarUrl, profileRefreshedAt: NOW });
    expect(d.userInfo).toHaveBeenCalledWith("act.fake-for-tests");
  });

  it("leaves fresh, inactive and YouTube accounts alone", async () => {
    accounts.push(
      account({ profileRefreshedAt: new Date(NOW.getTime() - HOUR) }),
      account({ status: "EXPIRED" }),
      account({ platform: "YOUTUBE" }),
    );
    const d = deps();
    expect(await refreshStaleTikTokProfiles(ctxA, d, NOW)).toBe(0);
    expect(d.accessToken).not.toHaveBeenCalled();
  });

  it("keeps the old name when TikTok returns none, and clears an avatar TikTok no longer has", async () => {
    accounts.push(account());
    await refreshStaleTikTokProfiles(ctxA, deps({ userInfo: async () => ({ openId: "o", displayName: "" }) }), NOW);
    expect(accounts[0]).toMatchObject({ displayName: "Old name", avatarUrl: null, profileRefreshedAt: NOW });
  });

  it("never throws and never logs the avatar URL or the token when TikTok fails", async () => {
    accounts.push(account());
    const before = { ...accounts[0] };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { PlatformError } = await import("@vywal/shared");
    const d = deps({ userInfo: async () => Promise.reject(new PlatformError("PLATFORM_DOWN", "down", { platformCode: "http_502" })) });
    expect(await refreshStaleTikTokProfiles(ctxA, d, NOW)).toBe(0);
    expect(accounts[0]).toEqual(before);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("http_502");
    expect(logged).not.toContain("tiktokcdn");
    expect(logged).not.toContain("act.fake-for-tests");
  });

  it("workspace isolation: refreshing workspace A never reads or writes workspace B's account", async () => {
    accounts.push(account({ id: "acc_b", workspaceId: "ws_b" }));
    const d = deps();
    expect(await refreshStaleTikTokProfiles(ctxA, d, NOW)).toBe(0);
    expect(d.accessToken).not.toHaveBeenCalled();
    expect(accounts[0]).toMatchObject({ displayName: "Old name" });
  });
});
