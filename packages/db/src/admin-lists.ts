/**
 * ADMIN-ONLY lists for /admin: users (searchable, paged), email campaigns, their send records and
 * the audit log. Same rules as admin-stats.ts:
 *  - Read-only. Each output field is built by hand from a narrow `select`; rows are never spread.
 *  - Emails leave only masked (k****@gmail.com). No titles, captions, file names or tokens, and no
 *    campaign body: the detail view shows counts and masked addresses only.
 *  - No access control here. Callers check ADMIN_EMAILS first (apps/web/src/lib/admin-data.ts).
 * Platform-level data: users, campaigns and audit events have no workspace.
 */
import type { PrismaClient } from "@prisma/client";
import { lagosDay, maskEmail } from "./admin-stats";

export type AdminListsDb = Pick<PrismaClient, "user" | "emailCampaign" | "emailSend" | "adminAuditEvent">;

export interface AdminUserRow {
  id: string;
  maskedEmail: string;
  signedUpAt: string;
  method: "google" | "email" | "other";
  verified: boolean;
  plan: string;
  posts: number;
  productUpdates: boolean;
}

const PLAN_ORDER = ["FREE", "CREATOR", "MANAGER"];
export const USERS_PAGE_SIZE = 25;

const userSelect = {
  id: true,
  email: true,
  createdAt: true,
  emailVerified: true,
  productUpdates: true,
  authAccounts: { select: { provider: true } },
  memberships: { select: { workspace: { select: { plan: true } } } },
  _count: { select: { posts: true } },
} as const;

async function toRows(
  db: AdminListsDb,
  users: {
    id: string;
    email: string;
    createdAt: Date;
    emailVerified: Date | null;
    productUpdates: boolean;
    authAccounts: { provider: string }[];
    memberships: { workspace: { plan: string } }[];
    _count: { posts: number };
  }[],
): Promise<AdminUserRow[]> {
  // passwordHash is only ever tested for null here; the hash itself is never selected.
  const withPassword = new Set(
    (await db.user.findMany({ where: { id: { in: users.map((u) => u.id) }, passwordHash: { not: null } }, select: { id: true } })).map(
      (u) => u.id,
    ),
  );
  return users.map((u) => ({
    id: u.id,
    maskedEmail: maskEmail(u.email),
    signedUpAt: u.createdAt.toISOString(),
    method: u.authAccounts.some((a) => a.provider === "google") ? "google" : withPassword.has(u.id) ? "email" : "other",
    verified: u.emailVerified !== null,
    plan: u.memberships.map((m) => m.workspace.plan).sort((a, b) => PLAN_ORDER.indexOf(b) - PLAN_ORDER.indexOf(a))[0] ?? "FREE",
    posts: u._count.posts,
    productUpdates: u.productUpdates === true,
  }));
}

/** Search is by part of the email, server-side; matches still come back masked. */
export function userSearchWhere(q: string | undefined) {
  const term = q?.trim().toLowerCase().slice(0, 100);
  return term ? { email: { contains: term, mode: "insensitive" as const } } : {};
}

export async function listUsers(
  db: AdminListsDb,
  { q, page = 1, pageSize = USERS_PAGE_SIZE }: { q?: string; page?: number; pageSize?: number },
): Promise<{ rows: AdminUserRow[]; total: number; page: number; pageCount: number }> {
  const where = userSearchWhere(q);
  const total = await db.user.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const users = await db.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (current - 1) * pageSize,
    take: pageSize,
    select: userSelect,
  });
  return { rows: await toRows(db, users), total, page: current, pageCount };
}

/** Every user for the Users CSV (masked emails), newest first, capped for the beta. */
export async function usersForCsv(db: AdminListsDb, q?: string, take = 5000): Promise<AdminUserRow[]> {
  const users = await db.user.findMany({ where: userSearchWhere(q), orderBy: { createdAt: "desc" }, take, select: userSelect });
  return toRows(db, users);
}

// ── Email campaigns ─────────────────────────────────────────────────────────

export interface CampaignRow {
  id: string;
  createdAt: string;
  subject: string;
  template: string;
  audience: string;
  status: string;
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
  sentAt: string | null;
  resumeAt: string | null;
}

const campaignSelect = {
  id: true,
  createdAt: true,
  subject: true,
  template: true,
  audience: true,
  status: true,
  recipients: true,
  sent: true,
  failed: true,
  skipped: true,
  sentAt: true,
  resumeAt: true,
} as const;

type CampaignPick = {
  [K in keyof typeof campaignSelect]: K extends "createdAt"
    ? Date
    : K extends "sentAt" | "resumeAt"
      ? Date | null
      : K extends "recipients" | "sent" | "failed" | "skipped"
        ? number
        : string;
};

const campaignRow = (c: CampaignPick): CampaignRow => ({
  id: c.id,
  createdAt: c.createdAt.toISOString(),
  subject: c.subject,
  template: c.template,
  audience: c.audience,
  status: c.status,
  recipients: c.recipients,
  sent: c.sent,
  failed: c.failed,
  skipped: c.skipped,
  sentAt: c.sentAt?.toISOString() ?? null,
  resumeAt: c.resumeAt?.toISOString() ?? null,
});

export async function listCampaigns(db: AdminListsDb, take = 50): Promise<CampaignRow[]> {
  const rows = await db.emailCampaign.findMany({ orderBy: { createdAt: "desc" }, take, select: campaignSelect });
  return rows.map(campaignRow);
}

export interface CampaignDetail extends CampaignRow {
  createdBy: string;
  pending: number;
  /** Failed and interrupted sends: masked address and code only. */
  problems: { maskedEmail: string; status: string; errorCode: string | null }[];
}

export async function campaignDetail(db: AdminListsDb, id: string): Promise<CampaignDetail | null> {
  const c = await db.emailCampaign.findUnique({ where: { id }, select: { ...campaignSelect, createdBy: true } });
  if (!c) return null;
  const [pending, problems] = await Promise.all([
    db.emailSend.count({ where: { campaignId: id, status: { in: ["PENDING", "SENDING"] } } }),
    db.emailSend.findMany({
      where: { campaignId: id, status: { in: ["FAILED", "BOUNCED", "COMPLAINED"] } },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { maskedEmail: true, status: true, errorCode: true },
    }),
  ]);
  return {
    ...campaignRow(c),
    createdBy: maskEmail(c.createdBy),
    pending,
    problems: problems.map((p) => ({ maskedEmail: p.maskedEmail, status: p.status, errorCode: p.errorCode })),
  };
}

/** Campaign emails sent since Lagos midnight, against EMAIL_DAILY_CAP. */
export async function sentToday(db: Pick<PrismaClient, "emailSend">, now: Date): Promise<number> {
  const midnight = new Date(Date.parse(`${lagosDay(now)}T00:00:00Z`) - 60 * 60_000);
  return db.emailSend.count({ where: { status: "SENT", sentAt: { gte: midnight } } });
}

// ── Audit log ──────────────────────────────────────────────────────────────

export interface AuditRow {
  at: string;
  admin: string;
  action: string;
  target: string | null;
  count: number | null;
  audience: string | null;
}

export async function recentAudit(
  db: AdminListsDb,
  { prefix, actions, take = 20 }: { prefix?: string; actions?: string[]; take?: number } = {},
): Promise<AuditRow[]> {
  const rows = await db.adminAuditEvent.findMany({
    where: actions ? { action: { in: actions } } : prefix ? { action: { startsWith: prefix } } : {},
    orderBy: { createdAt: "desc" },
    take,
    select: { createdAt: true, admin: true, action: true, target: true, meta: true },
  });
  return rows.map((r) => {
    const meta = r.meta && typeof r.meta === "object" && !Array.isArray(r.meta) ? (r.meta as Record<string, unknown>) : {};
    return {
      at: r.createdAt.toISOString(),
      admin: maskEmail(r.admin),
      action: r.action,
      target: r.target,
      count: typeof meta.count === "number" ? meta.count : null,
      audience: typeof meta.audience === "string" ? meta.audience : null,
    };
  });
}
