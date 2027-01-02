/**
 * The admin aggregates can't leak what they must never return. The fake database below ignores
 * every `select` and answers with rows stuffed with sensitive values (titles, captions, file
 * names, tokens, account names, full emails and password hashes), as a careless query would. The
 * output must contain none of them: each field is built by hand, never spread from a row.
 */
import { describe, expect, it } from "vitest";
import { dailyRows, getAdminStats, lagosMonthStart, maskEmail, perDay, rangeStart, type AdminStatsDb } from "../admin-stats";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in; only the shape the code uses matters */

const NOW = new Date("2027-01-15T12:00:00Z");
const SECRET = {
  title: "SECRET-TITLE Lagos food tour",
  caption: "SECRET-CAPTION follow for more",
  fileName: "SECRET-FILE holiday.mp4",
  access: "SECRET-ACCESS-TOKEN ya29.a0Af",
  refresh: "SECRET-REFRESH-TOKEN 1//0g",
  accountName: "SECRET-ACCOUNT Ada Creates",
  email: "ada.secret@gmail.com",
  passwordHash: "$argon2id$v=19$SECRET-HASH",
  errorMessage: "SECRET-ERROR-MESSAGE token ya29 rejected",
  r2Key: "SECRET-R2-KEY ws/video.mp4",
};

const d = (iso: string) => new Date(iso);

/** Everything a row could hold, whatever was asked for. */
const user = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  email: SECRET.email,
  name: SECRET.accountName,
  passwordHash: SECRET.passwordHash,
  createdAt: d(createdAt),
  emailVerified: d(createdAt),
  authAccounts: [{ provider: "google", providerAccountId: "g-SECRET" }],
  memberships: [{ workspace: { plan: "CREATOR", name: SECRET.accountName } }],
  _count: { posts: 3 },
  ...extra,
});
const target = (status: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id: "t",
  status,
  createdAt: d(createdAt),
  publishedAt: status === "PUBLISHED" ? d(createdAt) : null,
  errorType: status === "FAILED" ? "INVALID_MEDIA" : null,
  errorCode: status === "FAILED" ? "video_too_long" : null,
  errorMessage: SECRET.errorMessage,
  captionOverride: SECRET.caption,
  titleOverride: SECRET.title,
  externalPostUrl: "https://youtu.be/SECRET",
  socialAccount: { platform: "YOUTUBE", displayName: SECRET.accountName, encryptedAccessToken: SECRET.access, encryptedRefreshToken: SECRET.refresh },
  post: { createdAt: d("2027-01-10T10:00:00Z"), sharedCaption: SECRET.caption, sharedTitle: SECRET.title },
  ...extra,
});

function leakyDb(): AdminStatsDb {
  const users = [user("u1", "2027-01-14T09:00:00Z"), user("u2", "2027-01-10T09:00:00Z", { authAccounts: [] })];
  const targets = [
    target("PUBLISHED", "2027-01-14T10:00:00Z"),
    target("FAILED", "2027-01-13T10:00:00Z"),
    target("QUEUED", "2027-01-15T10:00:00Z"),
  ];
  const posts = [
    {
      id: "p1",
      createdBy: "u1",
      createdAt: d("2027-01-14T10:00:00Z"),
      sharedCaption: SECRET.caption,
      sharedTitle: SECRET.title,
      workspaceId: "w1",
      targets: targets.slice(0, 2),
    },
  ];
  const video = { fileName: SECRET.fileName, r2Key: SECRET.r2Key, sizeBytes: 50_000_000n };
  const db = {
    user: { count: async () => users.length, findMany: async () => users },
    waitlistEntry: { count: async () => 2, findMany: async () => [{ createdAt: d("2027-01-12T09:00:00Z"), email: SECRET.email }] },
    invite: {
      findMany: async () => [
        { email: SECRET.email, codeHash: "SECRET-HASH", waitlistJoinedAt: d("2027-01-11T09:00:00Z"), createdAt: d("2027-01-12T09:00:00Z"), usedAt: d("2027-01-13T09:00:00Z"), revokedAt: null },
      ],
    },
    post: {
      count: async () => posts.length,
      findMany: async () => posts,
      groupBy: async () => [{ workspaceId: "w1", _count: { _all: 10 }, sharedCaption: SECRET.caption }],
    },
    postTarget: { findMany: async () => targets },
    socialAccount: {
      findMany: async () => [{ workspaceId: "w1", displayName: SECRET.accountName, encryptedAccessToken: SECRET.access }],
      groupBy: async () => [
        { platform: "YOUTUBE", status: "ACTIVE", _count: { _all: 2 }, displayName: SECRET.accountName },
        { platform: "TIKTOK", status: "EXPIRED", _count: { _all: 1 }, encryptedAccessToken: SECRET.access },
      ],
    },
    video: { count: async () => 1, aggregate: async () => ({ _sum: { sizeBytes: 50_000_000n }, _avg: { sizeBytes: 50_000_000 }, ...video }) },
    workspace: { count: async () => 2, findMany: async () => [{ id: "w1", name: SECRET.accountName }, { id: "w2", name: SECRET.accountName }] },
    membership: { findMany: async () => [{ userId: "u2", user: { email: SECRET.email } }] },
    $queryRawUnsafe: async (sql: string) => {
      if (sql.includes("state = 'failed'"))
        return [
          {
            name: "publish",
            at: d("2027-01-15T10:00:00Z"),
            type: "AUTH_EXPIRED",
            code: SECRET.errorMessage,
            data: { token: SECRET.access },
          },
          { name: "metrics", at: d("2027-01-15T09:00:00Z"), type: SECRET.errorMessage, code: "quota_exceeded" },
          { name: "publish", at: null, type: null, code: SECRET.access },
        ];
      if (sql.includes("GROUP BY state"))
        return [
          { state: "created", later: false, n: 4 },
          { state: "created", later: true, n: 3 }, // a paused campaign's resume tomorrow: not waiting
          { state: "active", later: false, n: 1 },
          { state: "failed", later: false, n: 2 },
        ];
      if (sql.includes("heartbeat_on")) return [{ at: d("2027-01-15T11:59:00Z") }];
      if (sql.includes("completed_on")) return [{ at: d("2027-01-15T11:00:00Z") }];
      return [{ at: d("2027-01-15T11:10:00Z"), data: { token: SECRET.access } }];
    },
  };
  return db as unknown as AdminStatsDb;
}

describe("getAdminStats", () => {
  it("returns no titles, captions, file names, tokens, account names, full emails or hashes", async () => {
    const stats = await getAdminStats(leakyDb(), "30d", NOW, { freePostsPerMonth: 10, errorTypes: ["AUTH_EXPIRED", "RATE_LIMITED"] });
    const json = JSON.stringify(stats);
    for (const value of Object.values(SECRET)) expect(json).not.toContain(value);
    expect(json).not.toMatch(/SECRET/);
    // The only email-shaped value is masked.
    expect(stats.recentUsers.map((u) => u.maskedEmail)).toEqual(["a****@gmail.com", "a****@gmail.com"]);
  });

  it("returns only the documented keys", async () => {
    const stats = await getAdminStats(leakyDb(), "7d", NOW, { freePostsPerMonth: 10 });
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
    };
    walk(stats);
    const forbidden = ["email", "title", "caption", "fileName", "r2Key", "name", "displayName", "encryptedAccessToken", "encryptedRefreshToken", "passwordHash", "errorMessage", "externalPostUrl", "data", "codeHash"];
    for (const k of forbidden) expect(keys.has(k), k).toBe(false);
    expect(Object.keys(stats.recentUsers[0]!).sort()).toEqual(["id", "maskedEmail", "method", "plan", "posts", "signedUpAt", "verified"]);
  });

  it("counts what it should", async () => {
    const s = await getAdminStats(leakyDb(), "30d", NOW, { freePostsPerMonth: 10 });
    expect(s.posts).toMatchObject({ targets: 3, published: 1, failed: 1, inProgress: 1, topErrors: [{ code: "video_too_long", count: 1 }] });
    expect(s.posts.perPlatform).toEqual([{ platform: "YOUTUBE", published: 1, failed: 1, inProgress: 1, successPct: 50 }]);
    expect(s.accounts).toEqual({ connected: [{ platform: "YOUTUBE", count: 2 }], disconnectedOrExpired: 1 });
    expect(s.usage).toMatchObject({ storageBytes: 50_000_000, avgFileBytes: 50_000_000, workspaces: 2, postsThisMonth: { limit: 10, zero: 1, low: 0, high: 0, atLimit: 1 } });
    expect(s.waitlist).toMatchObject({ onListNow: 2, invited: 1, signedUp: 1, conversionPct: 100 });
    // Queued for 50 minutes with nothing finished for an hour: the worker looks stuck.
    expect(s.health).toMatchObject({ available: true, queued: 4, scheduled: 3, active: 1, failed: 2, stalled: true });
    expect(s.recentUsers.map((u) => u.method)).toEqual(["google", "email"]);
    // One published and one failed target: partly published. Platforms only, never the caption.
    expect(s.recentPosts).toEqual([{ at: "2027-01-14T10:00:00.000Z", platforms: ["YOUTUBE"], status: "PARTIAL" }]);
  });

  it("shows failed jobs by queue and a safe error code only", async () => {
    const s = await getAdminStats(leakyDb(), "7d", NOW, { freePostsPerMonth: 10, errorTypes: ["AUTH_EXPIRED"] });
    expect(s.health.failedJobs).toEqual([
      { queue: "publish", at: "2027-01-15T10:00:00.000Z", code: "AUTH_EXPIRED" },
      { queue: "metrics", at: "2027-01-15T09:00:00.000Z", code: "quota_exceeded" },
      { queue: "publish", at: null, code: "UNKNOWN" },
    ]);
  });

  it("reports the queue as unavailable when pg-boss's tables can't be read", async () => {
    const db = leakyDb() as any;
    db.$queryRawUnsafe = async () => Promise.reject(new Error('relation "pgboss.job" does not exist'));
    expect((await getAdminStats(db, "7d", NOW, { freePostsPerMonth: 10 })).health).toMatchObject({ available: false, stalled: false });
  });
});

describe("helpers", () => {
  it("masks an email to its first letter and domain", () => {
    expect(maskEmail("kolawole@gmail.com")).toBe("k****@gmail.com");
    expect(maskEmail("not-an-email")).toBe("****");
  });

  it("starts ranges at Lagos midnight and months in Lagos time", () => {
    expect(rangeStart("7d", NOW)?.toISOString()).toBe("2027-01-08T23:00:00.000Z");
    expect(rangeStart("all", NOW)).toBeNull();
    expect(lagosMonthStart(new Date("2027-01-31T23:30:00Z")).toISOString()).toBe("2027-01-31T23:00:00.000Z");
  });

  it("fills every day with a count, zeros included", () => {
    const days = perDay([d("2027-01-14T09:00:00Z"), d("2027-01-14T23:30:00Z")], rangeStart("7d", NOW), NOW);
    expect(days).toHaveLength(7);
    expect(days.at(-2)).toEqual({ day: "2027-01-14", count: 1 });
    expect(days.at(-1)).toEqual({ day: "2027-01-15", count: 1 }); // 23:30 UTC is 00:30 the next day in Lagos
  });

  it("turns the series into one CSV row per day", async () => {
    const rows = dailyRows(await getAdminStats(leakyDb(), "7d", NOW, { freePostsPerMonth: 10 }));
    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.day === "2027-01-14")).toMatchObject({ newUsers: 1, posts: 1, published: 1 });
  });
});
