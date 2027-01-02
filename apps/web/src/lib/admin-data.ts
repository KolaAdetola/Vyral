/**
 * The /admin page's data. Every call checks the signed-in user is an admin (ADMIN_EMAILS) first,
 * on the server, and 404s anyone else before a single query runs. Only then does it read the
 * cross-workspace totals from @vywal/db's admin-stats module, cached for 60 seconds per range.
 *
 * The cache key is the range alone: it holds totals only (no emails beyond the masked ones), and
 * nobody can reach it without passing the admin check below.
 */
import { cacheLife } from "next/cache";
import { ADMIN_RANGES, getAdminStats, prisma, type AdminRange, type AdminStats } from "@vywal/db";
import { PLANS } from "@vywal/shared";
import { requireAdmin } from "./admin";

export const RANGE_LABEL: Record<AdminRange, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  all: "All time",
};

/** The range from the URL, or 30 days when it's missing or not one of ours. */
export function parseRange(value: string | string[] | undefined | null): AdminRange {
  const v = Array.isArray(value) ? value[0] : value;
  return (ADMIN_RANGES as readonly string[]).includes(v ?? "") ? (v as AdminRange) : "30d";
}

async function cachedStats(range: AdminRange): Promise<AdminStats> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 120 });
  return getAdminStats(prisma, range, new Date(), {
    freePostsPerMonth: PLANS.FREE.postsPerMonth,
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
