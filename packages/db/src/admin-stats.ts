/**
 * ADMIN-ONLY, CROSS-WORKSPACE AGGREGATES for the /admin page.
 *
 * CLAUDE.md rule 1 says tenant queries go through workspaceDb(workspaceId). This module is the one
 * deliberate exception: the admin page needs totals across every workspace. To keep that safe:
 *  - Every query here is read-only and returns counts, sums, dates or statuses. Rows are never
 *    spread into the result: each output field is built by hand from a narrow `select`.
 *  - Nothing here returns a video title, caption, file name, platform token or account name. The
 *    only email that leaves is masked (k****@gmail.com), for the recent-users table.
 *  - It does no access control itself. Callers must check the signed-in user is an admin first
 *    (apps/web/src/lib/admin-data.ts does, on every call), and never expose it to anyone else.
 * Raw SQL is used only for pg-boss's own tables (pgboss.*), which are not tenant tables.
 */
import type { PrismaClient } from "@prisma/client";

export const ADMIN_RANGES = ["7d", "30d", "90d", "all"] as const;
export type AdminRange = (typeof ADMIN_RANGES)[number];

export type AdminStatsDb = Pick<
  PrismaClient,
  "user" | "waitlistEntry" | "invite" | "post" | "postTarget" | "socialAccount" | "video" | "workspace" | "membership" | "$queryRawUnsafe"
>;

export interface DayCount {
  /** Lagos calendar day, YYYY-MM-DD. */
  day: string;
  count: number;
}

export interface AdminStats {
  range: AdminRange;
  /** ISO time the numbers were read. */
  generatedAt: string;
  /** ISO start of the range, or null for all time. */
  since: string | null;
  users: {
    total: number;
    newInRange: number;
    newPerDay: DayCount[];
    active7d: number;
    active30d: number;
    byMethod: { google: number; emailPassword: number; other: number };
    verified: number;
    unverified: number;
  };
  waitlist: {
    joined: number;
    onListNow: number;
    invited: number;
    signedUp: number;
    /** signedUp / invited, 0-100, or null before anyone is invited. */
    conversionPct: number | null;
    unsubscribed: number;
    joinsPerDay: DayCount[];
  };
  posts: {
    posts: number;
    targets: number;
    published: number;
    failed: number;
    inProgress: number;
    perPlatform: { platform: string; published: number; failed: number; inProgress: number; successPct: number | null }[];
    postsPerDay: DayCount[];
    publishedPerDay: DayCount[];
    failedPerDay: DayCount[];
    /** Mean seconds from Publish (the post was created) to Published on the platform. */
    avgSecondsToPublish: number | null;
    topErrors: { code: string; count: number }[];
  };
  accounts: {
    connected: { platform: string; count: number }[];
    disconnectedOrExpired: number;
  };
  usage: {
    videos: number;
    storageBytes: number;
    avgFileBytes: number | null;
    workspaces: number;
    /** Free-plan workspaces by posts used this month (Lagos time) against the monthly limit. */
    postsThisMonth: { limit: number; zero: number; low: number; high: number; atLimit: number };
  };
  health: {
    /** False when pg-boss's tables couldn't be read (no worker has ever started against this database). */
    available: boolean;
    /** Jobs due to run now and waiting for the worker. */
    queued: number;
    /** Jobs set to start later (a paused campaign's 00:05 resume). Never a sign of trouble. */
    scheduled: number;
    active: number;
    failed: number;
    lastHeartbeat: string | null;
    lastCompleted: string | null;
    /** Jobs have waited over 15 minutes and nothing has finished in the last 15 minutes. */
    stalled: boolean;
    /** The 10 most recent failed jobs: queue name, when, and an error code. Never a message or the job's data. */
    failedJobs: { queue: string; at: string | null; code: string }[];
  };
  /** The 5 most recent posts: when, where to, and how it went. Never a title, caption or file name. */
  recentPosts: { at: string; platforms: string[]; status: "PUBLISHED" | "FAILED" | "PARTIAL" | "IN_PROGRESS" }[];
  recentUsers: {
    id: string;
    maskedEmail: string;
    signedUpAt: string;
    method: "google" | "email" | "other";
    verified: boolean;
    plan: string;
    posts: number;
  }[];
}

const DAY = 24 * 60 * 60_000;
const LAGOS_OFFSET = 60 * 60_000; // WAT is UTC+1 all year
const STALL_MS = 15 * 60_000;
const RANGE_DAYS: Record<Exclude<AdminRange, "all">, number> = { "7d": 7, "30d": 30, "90d": 90 };
/** All-time charts stop at two years of days, which is plenty for the beta. */
const MAX_DAYS = 730;

export const lagosDay = (d: Date) => new Date(d.getTime() + LAGOS_OFFSET).toISOString().slice(0, 10);

/** Start of the range: the Lagos midnight `n - 1` days before today, so "7d" is today and the 6 days before. */
export function rangeStart(range: AdminRange, now: Date): Date | null {
  if (range === "all") return null;
  const todayMidnight = Date.parse(`${lagosDay(now)}T00:00:00Z`) - LAGOS_OFFSET;
  return new Date(todayMidnight - (RANGE_DAYS[range] - 1) * DAY);
}

/** Start of this calendar month in Lagos, as the plan usage counts it. */
export function lagosMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + LAGOS_OFFSET);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - LAGOS_OFFSET);
}

/** One count per Lagos day from `from` to `now`, zeros included, so charts have no gaps. */
export function perDay(dates: (Date | null)[], from: Date | null, now: Date): DayCount[] {
  const real = dates.filter((d): d is Date => d instanceof Date);
  const startDay = from ? lagosDay(from) : real.length ? lagosDay(new Date(Math.min(...real.map((d) => d.getTime())))) : lagosDay(now);
  const counts = new Map<string, number>();
  for (const d of real) counts.set(lagosDay(d), (counts.get(lagosDay(d)) ?? 0) + 1);
  const out: DayCount[] = [];
  const last = lagosDay(now);
  let t = Date.parse(`${startDay}T00:00:00Z`);
  const end = Date.parse(`${last}T00:00:00Z`);
  if ((end - t) / DAY > MAX_DAYS) t = end - MAX_DAYS * DAY;
  for (; t <= end; t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, count: counts.get(day) ?? 0 });
  }
  return out;
}

/** k****@gmail.com: the first character and the domain, nothing else. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "****";
  return `${email[0]}****${email.slice(at)}`;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const num = (v: bigint | number | null | undefined) => (v == null ? 0 : Number(v));
const PLAN_ORDER = ["FREE", "CREATOR", "MANAGER"];

const SAFE_CODE = /^[A-Za-z0-9_]{1,64}$/;

/** A failed job's error code: one of ours (PlatformError types), else a short code, else UNKNOWN. */
export function jobErrorCode(type: string | null | undefined, code: string | null | undefined, known: readonly string[]): string {
  if (type && known.includes(type)) return type;
  if (code && SAFE_CODE.test(code)) return code;
  return "UNKNOWN";
}

async function queueHealth(db: AdminStatsDb, now: Date, errorTypes: readonly string[]): Promise<AdminStats["health"]> {
  try {
    // `later`: not due yet (start_after in the future), so the worker isn't behind on it.
    const states = await db.$queryRawUnsafe<{ state: string; later: boolean; n: number }[]>(
      "SELECT state::text AS state, (start_after > now()) AS later, count(*)::int AS n FROM pgboss.job GROUP BY state, later",
    );
    const [beat] = await db.$queryRawUnsafe<{ at: Date | null }[]>("SELECT max(heartbeat_on) AS at FROM pgboss.instance WHERE stopped_on IS NULL");
    const [done] = await db.$queryRawUnsafe<{ at: Date | null }[]>("SELECT max(completed_on) AS at FROM pgboss.job WHERE state = 'completed'");
    const [oldest] = await db.$queryRawUnsafe<{ at: Date | null }[]>(
      "SELECT min(created_on) AS at FROM pgboss.job WHERE state IN ('created', 'retry') AND start_after <= now()",
    );
    // Only these three fields are read from a failed job: never its data, message or stack.
    const failedRows = await db.$queryRawUnsafe<{ name: string; at: Date | null; type: string | null; code: string | null }[]>(
      "SELECT name, completed_on AS at, output->>'type' AS type, output->>'code' AS code FROM pgboss.job WHERE state = 'failed' ORDER BY completed_on DESC NULLS LAST LIMIT 10",
    );
    const n = (s: string, later?: boolean) =>
      states.filter((r) => r.state === s && (later === undefined || Boolean(r.later) === later)).reduce((t, r) => t + num(r.n), 0);
    const queued = n("created", false) + n("retry", false);
    const scheduled = n("created", true) + n("retry", true);
    const lastCompleted = done?.at ? new Date(done.at) : null;
    const oldestQueued = oldest?.at ? new Date(oldest.at) : null;
    const stalled =
      queued > 0 &&
      oldestQueued !== null &&
      now.getTime() - oldestQueued.getTime() > STALL_MS &&
      (!lastCompleted || now.getTime() - lastCompleted.getTime() > STALL_MS);
    return {
      available: true,
      queued,
      scheduled,
      active: n("active"),
      failed: n("failed"),
      lastHeartbeat: beat?.at ? new Date(beat.at).toISOString() : null,
      lastCompleted: lastCompleted?.toISOString() ?? null,
      stalled,
      failedJobs: failedRows.map((r) => ({
        queue: String(r.name).slice(0, 64),
        at: r.at ? new Date(r.at).toISOString() : null,
        code: jobErrorCode(r.type, r.code, errorTypes),
      })),
    };
  } catch {
    return { available: false, queued: 0, scheduled: 0, active: 0, failed: 0, lastHeartbeat: null, lastCompleted: null, stalled: false, failedJobs: [] };
  }
}

/**
 * Everything the admin page shows, for one range. `freePostsPerMonth` is the Free plan's monthly
 * limit (PLANS.FREE in @vywal/shared), passed in so this package doesn't depend on that one.
 */
export async function getAdminStats(
  db: AdminStatsDb,
  range: AdminRange,
  now: Date,
  { freePostsPerMonth, errorTypes = [] }: { freePostsPerMonth: number; errorTypes?: readonly string[] },
): Promise<AdminStats> {
  const since = rangeStart(range, now);
  const inRange = since ? { gte: since } : undefined;
  const week = new Date(now.getTime() - 7 * DAY);
  const month = new Date(now.getTime() - 30 * DAY);

  // ── Users ──
  const [usersTotal, newUsers, google, emailPassword, verified, unverified] = await Promise.all([
    db.user.count(),
    db.user.findMany({ where: { createdAt: inRange }, select: { createdAt: true } }),
    db.user.count({ where: { createdAt: inRange, authAccounts: { some: { provider: "google" } } } }),
    db.user.count({ where: { createdAt: inRange, passwordHash: { not: null }, authAccounts: { none: { provider: "google" } } } }),
    db.user.count({ where: { createdAt: inRange, emailVerified: { not: null } } }),
    db.user.count({ where: { createdAt: inRange, emailVerified: null } }),
  ]);

  async function activeSince(from: Date): Promise<number> {
    const [posters, connected] = await Promise.all([
      db.post.findMany({ where: { createdAt: { gte: from } }, select: { createdBy: true }, distinct: ["createdBy"] }),
      db.socialAccount.findMany({ where: { createdAt: { gte: from } }, select: { workspaceId: true }, distinct: ["workspaceId"] }),
    ]);
    const members = connected.length
      ? await db.membership.findMany({ where: { workspaceId: { in: connected.map((c) => c.workspaceId) } }, select: { userId: true } })
      : [];
    return new Set([...posters.map((p) => p.createdBy), ...members.map((m) => m.userId)]).size;
  }
  const [active7d, active30d] = await Promise.all([activeSince(week), activeSince(month)]);

  // ── Waitlist ──
  const [entries, onListNow, unsubscribed, waitlistInvites] = await Promise.all([
    db.waitlistEntry.findMany({ where: { createdAt: inRange }, select: { createdAt: true } }),
    db.waitlistEntry.count(),
    db.waitlistEntry.count({ where: { unsubscribedAt: since ? { gte: since } : { not: null } } }),
    db.invite.findMany({ where: { waitlistJoinedAt: { not: null } }, select: { waitlistJoinedAt: true, createdAt: true, usedAt: true, revokedAt: true } }),
  ]);
  const after = (d: Date | null) => d !== null && (!since || d >= since);
  // A resend revokes the earlier invite: count each person's live invite once.
  const liveInvites = waitlistInvites.filter((i) => !i.revokedAt);
  const invited = liveInvites.filter((i) => after(i.createdAt)).length;
  const signedUp = liveInvites.filter((i) => after(i.usedAt)).length;
  // Signed-up people have left the list (their entry is deleted), so their join date comes from the invite.
  const convertedJoins = liveInvites.filter((i) => i.usedAt && after(i.waitlistJoinedAt)).map((i) => i.waitlistJoinedAt);
  const joinDates = [...entries.map((e) => e.createdAt), ...convertedJoins];

  // ── Posts ──
  const [postCount, postDates, targets] = await Promise.all([
    db.post.count({ where: { createdAt: inRange } }),
    db.post.findMany({ where: { createdAt: inRange }, select: { createdAt: true } }),
    db.postTarget.findMany({
      where: { createdAt: inRange },
      select: {
        status: true,
        createdAt: true,
        publishedAt: true,
        errorType: true,
        errorCode: true,
        socialAccount: { select: { platform: true } },
        post: { select: { createdAt: true } },
      },
    }),
  ]);
  const byPlatform = new Map<string, { published: number; failed: number; inProgress: number }>();
  const errors = new Map<string, number>();
  let publishMs = 0;
  let publishN = 0;
  for (const t of targets) {
    const p = byPlatform.get(t.socialAccount.platform) ?? { published: 0, failed: 0, inProgress: 0 };
    if (t.status === "PUBLISHED") {
      p.published += 1;
      if (t.publishedAt) {
        publishMs += t.publishedAt.getTime() - t.post.createdAt.getTime();
        publishN += 1;
      }
    } else if (t.status === "FAILED") {
      p.failed += 1;
      const code = t.errorCode || t.errorType || "UNKNOWN";
      errors.set(code, (errors.get(code) ?? 0) + 1);
    } else p.inProgress += 1;
    byPlatform.set(t.socialAccount.platform, p);
  }
  const statusCount = (s: string) => targets.filter((t) => t.status === s).length;

  // ── Accounts, usage ──
  const monthStart = lagosMonthStart(now);
  const [accountGroups, videos, storage, workspaces, freeWorkspaces, postsThisMonth] = await Promise.all([
    db.socialAccount.groupBy({ by: ["platform", "status"], _count: { _all: true } }),
    db.video.count({ where: { createdAt: inRange, status: "READY" } }),
    db.video.aggregate({ where: { status: "READY" }, _sum: { sizeBytes: true }, _avg: { sizeBytes: true } }),
    db.workspace.count(),
    db.workspace.findMany({ where: { plan: "FREE" }, select: { id: true } }),
    db.post.groupBy({ by: ["workspaceId"], where: { createdAt: { gte: monthStart }, paidWithCredit: false }, _count: { _all: true } }),
  ]);
  const connected = new Map<string, number>();
  let disconnectedOrExpired = 0;
  for (const g of accountGroups) {
    if (g.status === "ACTIVE") connected.set(g.platform, (connected.get(g.platform) ?? 0) + g._count._all);
    else disconnectedOrExpired += g._count._all;
  }
  const used = new Map(postsThisMonth.map((g) => [g.workspaceId, g._count._all]));
  const half = Math.floor(freePostsPerMonth / 2);
  const buckets = { limit: freePostsPerMonth, zero: 0, low: 0, high: 0, atLimit: 0 };
  for (const w of freeWorkspaces) {
    const n = used.get(w.id) ?? 0;
    if (n === 0) buckets.zero += 1;
    else if (n >= freePostsPerMonth) buckets.atLimit += 1;
    else if (n <= half) buckets.low += 1;
    else buckets.high += 1;
  }

  // ── Recent posts: dates, platforms and statuses only ──
  const latestPosts = await db.post.findMany({
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { createdAt: true, targets: { select: { status: true, socialAccount: { select: { platform: true } } } } },
  });

  // ── Recent users ──
  const recent = await db.user.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      email: true,
      createdAt: true,
      emailVerified: true,
      authAccounts: { select: { provider: true } },
      memberships: { select: { workspace: { select: { plan: true } } } },
      _count: { select: { posts: true } },
    },
  });
  const withPassword = new Set(
    (await db.user.findMany({ where: { id: { in: recent.map((u) => u.id) }, passwordHash: { not: null } }, select: { id: true } })).map((u) => u.id),
  );

  return {
    range,
    generatedAt: now.toISOString(),
    since: since?.toISOString() ?? null,
    users: {
      total: usersTotal,
      newInRange: newUsers.length,
      newPerDay: perDay(
        newUsers.map((u) => u.createdAt),
        since,
        now,
      ),
      active7d,
      active30d,
      byMethod: { google, emailPassword, other: Math.max(0, newUsers.length - google - emailPassword) },
      verified,
      unverified,
    },
    waitlist: {
      joined: joinDates.length,
      onListNow,
      invited,
      signedUp,
      conversionPct: pct(signedUp, invited),
      unsubscribed,
      joinsPerDay: perDay(joinDates, since, now),
    },
    posts: {
      posts: postCount,
      targets: targets.length,
      published: statusCount("PUBLISHED"),
      failed: statusCount("FAILED"),
      inProgress: statusCount("QUEUED") + statusCount("POSTING"),
      perPlatform: [...byPlatform.entries()]
        .map(([platform, c]) => ({ platform, ...c, successPct: pct(c.published, c.published + c.failed) }))
        .sort((a, b) => a.platform.localeCompare(b.platform)),
      postsPerDay: perDay(
        postDates.map((p) => p.createdAt),
        since,
        now,
      ),
      publishedPerDay: perDay(
        targets.filter((t) => t.status === "PUBLISHED").map((t) => t.publishedAt ?? t.createdAt),
        since,
        now,
      ),
      failedPerDay: perDay(
        targets.filter((t) => t.status === "FAILED").map((t) => t.createdAt),
        since,
        now,
      ),
      avgSecondsToPublish: publishN ? Math.round(publishMs / publishN / 1000) : null,
      topErrors: [...errors.entries()]
        .map(([code, count]) => ({ code, count }))
        .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
        .slice(0, 5),
    },
    accounts: {
      connected: [...connected.entries()].map(([platform, count]) => ({ platform, count })).sort((a, b) => a.platform.localeCompare(b.platform)),
      disconnectedOrExpired,
    },
    usage: {
      videos,
      storageBytes: num(storage._sum.sizeBytes),
      avgFileBytes: storage._avg.sizeBytes == null ? null : Math.round(Number(storage._avg.sizeBytes)),
      workspaces,
      postsThisMonth: buckets,
    },
    health: await queueHealth(db, now, errorTypes),
    recentPosts: latestPosts.map((p) => {
      const statuses = p.targets.map((t) => t.status);
      const done = statuses.filter((x) => x === "PUBLISHED").length;
      const bad = statuses.filter((x) => x === "FAILED").length;
      const status =
        statuses.length > 0 && done === statuses.length
          ? "PUBLISHED"
          : statuses.length > 0 && bad === statuses.length
            ? "FAILED"
            : done + bad === statuses.length && statuses.length > 0
              ? "PARTIAL"
              : "IN_PROGRESS";
      return { at: p.createdAt.toISOString(), platforms: [...new Set(p.targets.map((t) => t.socialAccount.platform))].sort(), status };
    }),
    recentUsers: recent.map((u) => ({
      id: u.id,
      maskedEmail: maskEmail(u.email),
      signedUpAt: u.createdAt.toISOString(),
      method: u.authAccounts.some((a) => a.provider === "google") ? "google" : withPassword.has(u.id) ? "email" : "other",
      verified: u.emailVerified !== null,
      plan: u.memberships.map((m) => m.workspace.plan).sort((a, b) => PLAN_ORDER.indexOf(b) - PLAN_ORDER.indexOf(a))[0] ?? "FREE",
      posts: u._count.posts,
    })),
  };
}

/** The daily numbers as rows, for the admin CSV download. */
export function dailyRows(stats: AdminStats): { day: string; newUsers: number; waitlistJoins: number; posts: number; published: number; failed: number }[] {
  const at = (series: DayCount[]) => new Map(series.map((d) => [d.day, d.count]));
  const maps = {
    newUsers: at(stats.users.newPerDay),
    waitlistJoins: at(stats.waitlist.joinsPerDay),
    posts: at(stats.posts.postsPerDay),
    published: at(stats.posts.publishedPerDay),
    failed: at(stats.posts.failedPerDay),
  };
  const days = [...new Set([...maps.newUsers.keys(), ...maps.waitlistJoins.keys(), ...maps.posts.keys()])].sort();
  return days.map((day) => ({
    day,
    newUsers: maps.newUsers.get(day) ?? 0,
    waitlistJoins: maps.waitlistJoins.get(day) ?? 0,
    posts: maps.posts.get(day) ?? 0,
    published: maps.published.get(day) ?? 0,
    failed: maps.failed.get(day) ?? 0,
  }));
}
