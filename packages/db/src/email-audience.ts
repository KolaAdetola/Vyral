/**
 * Who an admin email campaign goes to (/admin/emails). Used by the web app to count recipients
 * before sending and to create the send records, and by the worker to re-check each person just
 * before their email goes out.
 *
 * The rules, which nothing else may bypass:
 *  - Waitlist audiences reach only entries that have not unsubscribed.
 *  - The product-updates audience reaches only users who turned productUpdates on in Settings.
 *  - A single address is allowed only if it is one of those people, or an admin (ADMIN_EMAILS).
 *    Anyone else is refused: we never email people who didn't ask to hear from us.
 *  - Any address whose earlier send bounced or drew a complaint is always left out.
 * The database `where` does the filtering, and every rule is checked again on the returned rows,
 * so a wrong query can't widen an audience.
 *
 * Platform-level data (no workspace): these are waitlist entries and user accounts, not tenant rows.
 */
import type { PrismaClient } from "@prisma/client";

export type AudienceDb = Pick<PrismaClient, "waitlistEntry" | "user" | "emailSend">;

export type CampaignAudience = "WAITLIST_NOT_INVITED" | "WAITLIST_ALL" | "PRODUCT_UPDATES" | "SINGLE" | "SELECTED_WAITLIST";

export interface AudienceRecipient {
  kind: "WAITLIST" | "USER";
  id: string;
  email: string;
  emailHash: string;
  /** An ADMIN_EMAILS address reached through the single-address audience. */
  isAdmin: boolean;
}

export interface AudienceOptions {
  /** emailHash from @vywal/shared/server (keyed from AUTH_SECRET). */
  hash: (email: string) => string;
  /** Lowercased ADMIN_EMAILS. */
  adminEmails: ReadonlySet<string>;
  singleEmail?: string;
  selectedIds?: string[];
}

export type AudienceResult =
  { ok: true; recipients: AudienceRecipient[] } | { ok: false; error: "not_allowed" | "missing_address" | "missing_selection" };

/** Statuses that keep an address out of every later campaign. */
export const SUPPRESSED_STATUSES = ["BOUNCED", "COMPLAINED"] as const;

const lower = (e: string) => e.trim().toLowerCase();

async function suppressedHashes(db: AudienceDb): Promise<Set<string>> {
  const rows = await db.emailSend.findMany({
    where: { status: { in: [...SUPPRESSED_STATUSES] } },
    select: { emailHash: true, status: true },
    distinct: ["emailHash"],
  });
  return new Set(rows.filter((r) => (SUPPRESSED_STATUSES as readonly string[]).includes(r.status)).map((r) => r.emailHash));
}

type WaitlistRow = { id: string; email: string; invitedAt: Date | null; unsubscribedAt: Date | null };
type UserRow = { id: string; email: string; productUpdates: boolean };

const waitlistSelect = { id: true, email: true, invitedAt: true, unsubscribedAt: true } as const;
const userSelect = { id: true, email: true, productUpdates: true } as const;

/** May this waitlist entry get a campaign email right now? */
export const waitlistAllowed = (row: Pick<WaitlistRow, "unsubscribedAt">) => row.unsubscribedAt === null;
/** May this user get a campaign email right now? Admins may always be sent a single email. */
export const userAllowed = (row: Pick<UserRow, "email" | "productUpdates">, adminEmails: ReadonlySet<string>, single: boolean) =>
  row.productUpdates === true || (single && adminEmails.has(lower(row.email)));

export async function resolveAudience(db: AudienceDb, audience: CampaignAudience, opts: AudienceOptions): Promise<AudienceResult> {
  const suppressed = await suppressedHashes(db);
  const out = new Map<string, AudienceRecipient>();
  const add = (kind: AudienceRecipient["kind"], row: { id: string; email: string }, isAdmin = false) => {
    const emailHash = opts.hash(row.email);
    if (suppressed.has(emailHash) || out.has(emailHash)) return;
    out.set(emailHash, { kind, id: row.id, email: lower(row.email), emailHash, isAdmin });
  };

  switch (audience) {
    case "WAITLIST_NOT_INVITED":
    case "WAITLIST_ALL": {
      const notInvited = audience === "WAITLIST_NOT_INVITED";
      const rows: WaitlistRow[] = await db.waitlistEntry.findMany({
        where: { unsubscribedAt: null, ...(notInvited ? { invitedAt: null } : {}) },
        select: waitlistSelect,
        orderBy: { createdAt: "asc" },
      });
      for (const r of rows) if (waitlistAllowed(r) && (!notInvited || r.invitedAt === null)) add("WAITLIST", r);
      break;
    }
    case "SELECTED_WAITLIST": {
      const ids = [...new Set(opts.selectedIds ?? [])];
      if (!ids.length) return { ok: false, error: "missing_selection" };
      const rows: WaitlistRow[] = await db.waitlistEntry.findMany({
        where: { id: { in: ids }, unsubscribedAt: null },
        select: waitlistSelect,
        orderBy: { createdAt: "asc" },
      });
      for (const r of rows) if (ids.includes(r.id) && waitlistAllowed(r)) add("WAITLIST", r);
      break;
    }
    case "PRODUCT_UPDATES": {
      const rows: UserRow[] = await db.user.findMany({
        where: { productUpdates: true },
        select: userSelect,
        orderBy: { createdAt: "asc" },
      });
      for (const r of rows) if (userAllowed(r, opts.adminEmails, false)) add("USER", r);
      break;
    }
    case "SINGLE": {
      const email = opts.singleEmail ? lower(opts.singleEmail) : "";
      if (!email) return { ok: false, error: "missing_address" };
      const entry: WaitlistRow | null = await db.waitlistEntry.findUnique({ where: { email }, select: waitlistSelect });
      if (entry && lower(entry.email) === email && waitlistAllowed(entry)) {
        add("WAITLIST", entry);
        break;
      }
      const user: UserRow | null = await db.user.findUnique({ where: { email }, select: userSelect });
      if (user && lower(user.email) === email && userAllowed(user, opts.adminEmails, true)) {
        add("USER", user, opts.adminEmails.has(email));
        break;
      }
      return { ok: false, error: "not_allowed" };
    }
  }
  return { ok: true, recipients: [...out.values()] };
}

/**
 * The send-time check for one recipient: is this person still on the list? Returns their current
 * address, or null to skip them (unsubscribed, opted out, deleted, or now suppressed).
 */
export async function recheckRecipient(
  db: AudienceDb,
  r: { kind: "WAITLIST" | "USER"; id: string; emailHash: string },
  opts: Pick<AudienceOptions, "hash" | "adminEmails"> & { single: boolean },
): Promise<string | null> {
  const row =
    r.kind === "WAITLIST"
      ? await db.waitlistEntry.findUnique({ where: { id: r.id }, select: waitlistSelect })
      : await db.user.findUnique({ where: { id: r.id }, select: userSelect });
  if (!row) return null;
  const allowed = r.kind === "WAITLIST" ? waitlistAllowed(row as WaitlistRow) : userAllowed(row as UserRow, opts.adminEmails, opts.single);
  if (!allowed) return null;
  // The address changed since the campaign was made: that's not the person who was counted.
  if (opts.hash(row.email) !== r.emailHash) return null;
  const bad = await db.emailSend.findFirst({
    where: { emailHash: r.emailHash, status: { in: [...SUPPRESSED_STATUSES] } },
    select: { status: true },
  });
  if (bad && (SUPPRESSED_STATUSES as readonly string[]).includes(bad.status)) return null;
  return lower(row.email);
}
