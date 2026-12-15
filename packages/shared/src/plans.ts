/**
 * Vywal's pricing plans, in ONE place. The web app (composer, usage meter, /app/billing) and the
 * worker (publish job) both read limits from here. Edit the numbers below; nothing else hardcodes them.
 *
 * A "post" is one video published to any number of platforms: we count Posts, not PostTargets.
 * Usage is counted live from the posts table per calendar month in Lagos time (WAT, UTC+1, no
 * daylight saving), so there is no separate usage table to keep in sync. Posts paid for with a
 * credit (Post.paidWithCredit) don't count towards the monthly allowance.
 *
 * Billing is OFF for the closed beta (BILLING_ENABLED unset or "false"): plans and usage still
 * show, but nothing is blocked and no credit is spent. See docs/PHASES.md, "Billing".
 */

/** Must match the Plan enum in packages/db/prisma/schema.prisma (the type check in each app catches drift). */
export const PLAN_KEYS = ["FREE", "CREATOR", "MANAGER"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export interface PlanConfig {
  key: PlanKey;
  name: string;
  who: string;
  priceNgn: number;
  /** Env var holding the USD price; prices in dollars aren't set yet. */
  usdPriceEnv?: string;
  /** null means unlimited. */
  postsPerMonth: number | null;
  maxConnectedAccounts: number;
  maxWorkspaces: number;
  seats: number;
  /** Keeps stats snapshots beyond the latest numbers (not enforced yet). */
  statsHistory: boolean;
}

export const PLANS = {
  FREE: {
    key: "FREE",
    name: "Free",
    who: "Try Vywal with a few posts a month",
    priceNgn: 0,
    postsPerMonth: 10,
    maxConnectedAccounts: 2,
    maxWorkspaces: 1,
    seats: 1,
    statsHistory: false,
  },
  CREATOR: {
    key: "CREATOR",
    name: "Creator",
    who: "For creators posting most days",
    priceNgn: 5000,
    usdPriceEnv: "PRICE_USD_CREATOR",
    postsPerMonth: 60,
    maxConnectedAccounts: 5,
    maxWorkspaces: 1,
    seats: 1,
    statsHistory: true,
  },
  // Placeholder limits: easy to change here before launch.
  MANAGER: {
    key: "MANAGER",
    name: "Manager",
    who: "For managers running several brands",
    priceNgn: 14000,
    usdPriceEnv: "PRICE_USD_MANAGER",
    postsPerMonth: null,
    maxConnectedAccounts: 25,
    maxWorkspaces: 10,
    seats: 5,
    statsHistory: true,
  },
} as const satisfies Record<PlanKey, PlanConfig>;

/** Extra posts for any plan. Credits never expire and are used only after the monthly allowance. */
export const CREDIT_PACK = {
  name: "Credit pack",
  priceNgn: 1500,
  usdPriceEnv: "PRICE_USD_CREDIT_PACK",
  posts: 10,
  expires: false,
} as const;

type Env = Record<string, string | undefined>;

/** BILLING_ENABLED=true turns limits on. Anything else (including unset) is the free beta. */
export function billingEnabled(env: Env = process.env): boolean {
  return env.BILLING_ENABLED === "true";
}

/** A USD placeholder price from env (e.g. PRICE_USD_CREATOR=4), or null while unset. */
export function priceUsd(item: { priceNgn: number; usdPriceEnv?: string }, env: Env = process.env): number | null {
  if (!item.usdPriceEnv) return 0;
  const raw = env[item.usdPriceEnv]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The plan for a workspace. An unknown value falls back to Free, never to a bigger plan. */
export function getPlan(workspace: { plan: string }): PlanConfig {
  return (PLANS as Record<string, PlanConfig>)[workspace.plan] ?? PLANS.FREE;
}

// ── Months ────────────────────────────────────────────────────────────────────

/** Nigeria is UTC+1 all year. */
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

/** The calendar month (Lagos time) containing `at`, as UTC instants: [start, end). */
export function usageMonth(at: Date): { start: Date; end: Date } {
  const local = new Date(at.getTime() + LAGOS_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m, 1) - LAGOS_OFFSET_MS),
    end: new Date(Date.UTC(y, m + 1, 1) - LAGOS_OFFSET_MS),
  };
}

/** Anything with a Prisma-style post.count, e.g. workspaceDb(workspaceId). Keeps this file DB-free. */
export interface PostCounter {
  post: {
    count(args: { where: { createdAt: { gte: Date; lt: Date }; paidWithCredit: boolean } }): Promise<number>;
  };
}

/**
 * Posts that used the monthly allowance in the month containing `now`. Pass a workspace-scoped
 * client (workspaceDb) so only that workspace's posts are counted. `before` counts only posts made
 * before that moment, which the publish job uses to judge one post as of when it was made.
 */
export function postsUsedThisMonth(db: PostCounter, now: Date = new Date(), before?: Date): Promise<number> {
  const { start, end } = usageMonth(now);
  const lt = before && before < end ? before : end;
  return db.post.count({ where: { createdAt: { gte: start, lt }, paidWithCredit: false } });
}

// ── The decision ──────────────────────────────────────────────────────────────

export interface WorkspaceUsage {
  plan: string;
  creditBalance: number;
  postsUsedThisMonth: number;
}

export type PublishDecision =
  | { ok: true; charge: "none" | "allowance" | "credit"; reason?: undefined }
  | { ok: false; charge?: undefined; reason: string };

/**
 * Can this workspace publish one more post? Server-side only (create-post and the publish job).
 * Order: the monthly allowance first, then credits. With billing off, always yes and nothing is charged.
 */
export function canPublish(
  usage: WorkspaceUsage,
  opts: { billingEnabled?: boolean } = {},
): PublishDecision {
  if (!(opts.billingEnabled ?? billingEnabled())) return { ok: true, charge: "none" };
  const plan = getPlan(usage);
  if (plan.postsPerMonth === null || usage.postsUsedThisMonth < plan.postsPerMonth) {
    return { ok: true, charge: "allowance" };
  }
  if (usage.creditBalance > 0) return { ok: true, charge: "credit" };
  return {
    ok: false,
    reason: `You've used all ${plan.postsPerMonth} posts on the ${plan.name} plan this month. Upgrade or buy credits to post more.`,
  };
}

/** For the usage meter: "3 of 10 posts this month", or "3 posts this month" when unlimited. */
export function usageLabel(usage: WorkspaceUsage): string {
  const limit = getPlan(usage).postsPerMonth;
  const n = usage.postsUsedThisMonth;
  return limit === null ? `${n} post${n === 1 ? "" : "s"} this month` : `${n} of ${limit} posts this month`;
}

/** The error type create-post returns when a plan limit blocks a post; the composer shows the upgrade prompt. */
export const PLAN_LIMIT_ERROR = "PLAN_LIMIT";
