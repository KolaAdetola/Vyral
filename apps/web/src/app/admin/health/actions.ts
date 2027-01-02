"use server";

import { updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { ADMIN_STATS_TAG } from "@/lib/admin-data";

/** Health's Refresh: drop the 60-second stats cache so the next read is live. Admins only. */
export async function refreshStatsAction(): Promise<void> {
  await requireAdmin();
  updateTag(ADMIN_STATS_TAG);
}
