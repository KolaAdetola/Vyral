/**
 * The /admin pages' data. Every call checks the signed-in user is an admin (ADMIN_EMAILS) first,
 * on the server, and 404s anyone else before a single query runs. Only then does it read from
 * @vywal/db's admin modules (admin-stats: totals; admin-lists: masked lists and campaigns).
 *
 * The stats are cached for 60 seconds per range, tagged "admin-stats" so Health's Refresh can
 * clear them. The cache key is the range alone: it holds totals only (no emails beyond the masked
 * ones), and nobody can reach it without passing the admin check below.
 */
import { cacheLife, cacheTag } from "next/cache";
import {
  ADMIN_RANGES,
  campaignDetail,
  getAdminStats,
  listCampaigns,
  listUsers,
  prisma,
  recentAudit,
  sentToday,
  type AdminRange,
  type AdminStats,
  type AuditRow,
  type CampaignDetail,
  type CampaignRow,
} from "@vywal/db";
import { PLANS, PLATFORM_ERROR_TYPES, emailDailyCap } from "@vywal/shared";
import { requireAdmin } from "./admin";

export const RANGE_LABEL: Record<AdminRange, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  all: "All time",
};

/** Short labels for the range filter: 7d, 30d, 90d, All. */
export const RANGE_SHORT: Record<AdminRange, string> = { "7d": "7d", "30d": "30d", "90d": "90d", all: "All" };

export const ADMIN_STATS_TAG = "admin-stats";

/** The range from the URL, or 30 days when it's missing or not one of ours. */
export function parseRange(value: string | string[] | undefined | null): AdminRange {
  const v = Array.isArray(value) ? value[0] : value;
  return (ADMIN_RANGES as readonly string[]).includes(v ?? "") ? (v as AdminRange) : "30d";
}

/** "the last 30 days" / "all time", for sentences. */
export const rangeText = (range: AdminRange) => (range === "all" ? "all time" : `the last ${RANGE_LABEL[range]}`);
/** "Last 30 days" / "All time", for hints under a number. */
export const rangeHint = (range: AdminRange) => (range === "all" ? "All time" : `Last ${RANGE_LABEL[range]}`);

async function cachedStats(range: AdminRange): Promise<AdminStats> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 120 });
  cacheTag(ADMIN_STATS_TAG);
  return getAdminStats(prisma, range, new Date(), {
    freePostsPerMonth: PLANS.FREE.postsPerMonth,
    errorTypes: PLATFORM_ERROR_TYPES,
  });
}

export interface AdminDataDeps {
  requireAdmin: () => Promise<string>;
  load: (range: AdminRange) => Promise<AdminStats>;
}

const defaults: AdminDataDeps = { requireAdmin, load: cachedStats };

/** The admin's numbers for one range. Throws Next's 404 for anyone who isn't an admin. */
export async function adminStats(range: AdminRange, deps: AdminDataDeps = defaults): Promise<AdminStats> {
  await deps.requireAdmin();
  return deps.load(range);
}

// ── Lists (never cached: they're paged, searched, or change as a campaign sends) ──

export interface AdminListDeps {
  requireAdmin: () => Promise<string>;
}

const listDefaults: AdminListDeps = { requireAdmin };

export async function adminUsers(q: string | undefined, page: number, deps: AdminListDeps = listDefaults) {
  await deps.requireAdmin();
  return listUsers(prisma, { q, page });
}

export async function adminCampaigns(deps: AdminListDeps = listDefaults): Promise<CampaignRow[]> {
  await deps.requireAdmin();
  return listCampaigns(prisma);
}

export async function adminCampaign(id: string, deps: AdminListDeps = listDefaults): Promise<CampaignDetail | null> {
  await deps.requireAdmin();
  if (typeof id !== "string" || id.length === 0 || id.length > 64) return null;
  return campaignDetail(prisma, id);
}

export async function adminSendAudit(deps: AdminListDeps = listDefaults): Promise<AuditRow[]> {
  await deps.requireAdmin();
  // Sends, tests and resumes. Reveals are in the audit table too, but they aren't emails sent.
  return recentAudit(prisma, { actions: ["email.send", "email.test", "email.resume"], take: 20 });
}

/** Campaign emails sent today (Lagos) and the daily cap. */
export async function adminSendQuota(deps: AdminListDeps = listDefaults): Promise<{ sent: number; cap: number }> {
  await deps.requireAdmin();
  return { sent: await sentToday(prisma, new Date()), cap: emailDailyCap() };
}
