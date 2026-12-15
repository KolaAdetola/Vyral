/**
 * Plan and usage for the current workspace, for the usage meter and /app/billing. Limits come from
 * packages/shared/src/plans.ts; this file only reads the workspace's numbers.
 */
import { prisma, workspaceDb, type Plan } from "@vywal/db";
import { billingEnabled, getPlan, postsUsedThisMonth, usageLabel, usageMonth, type PlanConfig, type PlanKey } from "@vywal/shared";
import type { WorkspaceContext } from "./permissions";

// Compile-time check that the database enum and PLAN_KEYS agree: adding a plan to one only fails the build.
const PLAN_SYNC = { FREE: "FREE", CREATOR: "CREATOR", MANAGER: "MANAGER" } as const satisfies Record<Plan, PlanKey> &
  Record<PlanKey, Plan>;
void PLAN_SYNC;

export interface WorkspaceUsageView {
  plan: PlanConfig;
  creditBalance: number;
  used: number;
  /** null when the plan is unlimited. */
  limit: number | null;
  label: string;
  /** 0 to 1, for the meter bar. */
  fraction: number;
  /** The first moment of next month (Lagos time), when the count resets. */
  resetsAt: Date;
  billingEnabled: boolean;
}

export function usageView(
  input: { plan: string; creditBalance: number; used: number },
  now: Date,
  billing: boolean,
): WorkspaceUsageView {
  const plan = getPlan(input);
  const limit = plan.postsPerMonth;
  const usage = { plan: input.plan, creditBalance: input.creditBalance, postsUsedThisMonth: input.used };
  return {
    plan,
    creditBalance: input.creditBalance,
    used: input.used,
    limit,
    label: usageLabel(usage),
    fraction: limit === null ? 0 : Math.min(1, input.used / limit),
    resetsAt: usageMonth(now).end,
    billingEnabled: billing,
  };
}

export async function getWorkspaceUsage(ctx: WorkspaceContext, now: Date = new Date()): Promise<WorkspaceUsageView> {
  // Workspace isn't a tenant table; the id comes from the verified context. Posts go through workspaceDb.
  const [ws, used] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { plan: true, creditBalance: true } }),
    postsUsedThisMonth(workspaceDb(ctx.workspaceId), now),
  ]);
  return usageView({ plan: ws?.plan ?? "FREE", creditBalance: ws?.creditBalance ?? 0, used }, now, billingEnabled());
}

/** 5000 → "₦5,000". */
export const fmtNaira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** The day the monthly count resets, in Lagos time: "1 Jan". */
export const fmtResetDay = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

/** A plan card's feature list, written from PLANS so the page never disagrees with the limits. */
export function planFeatures(p: PlanConfig): string[] {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return [
    p.postsPerMonth === null ? "Unlimited posts" : `${p.postsPerMonth} posts a month`,
    n(p.maxConnectedAccounts, "connected account", "connected accounts"),
    n(p.maxWorkspaces, "workspace", "workspaces"),
    p.seats === 1 ? "Just you" : `${p.seats} team members`,
    p.statsHistory ? "Stats history" : "Latest stats",
  ];
}
