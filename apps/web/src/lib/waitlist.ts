/**
 * The early-access waitlist: joining from the landing page, unsubscribing, and inviting people from
 * the admin page. Pure logic over a WaitlistStore (tested without a database); prismaWaitlistStore
 * at the bottom is the real one.
 *
 * Rules:
 *  - One answer for everyone: joining with an email that's already on the list looks exactly like
 *    joining for the first time, so the form can't be used to find out who signed up.
 *  - Only a new entry gets the confirmation email. An email that unsubscribed stays unsubscribed:
 *    someone else typing it in can't put it back on the list.
 *  - The bot check (Turnstile) runs before anything is counted or stored, then IP and email limits.
 *  - Every waitlist and invite email carries a signed unsubscribe link (no login needed), and an
 *    unsubscribed entry is never emailed again.
 *  - Entries older than 12 months are deleted (/privacy). Emails and tokens are never logged.
 *
 * Not tenant tables (nobody on the list has a workspace), so the bare client is correct here.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma, type WaitlistRole } from "@vywal/db";
import { waitlistJoinSchema, type WaitlistJoinInput } from "@vywal/shared";
import { appBaseUrl, getEmailDriver, type EmailDriver, type EmailMessage } from "./email";
import { renderEmail } from "./email-layout";
import { inviteLink, newInviteCode } from "./invites";
import { allowAttempt, prismaRateLimitStore, type RateLimitStore } from "./rate-limit";
import { getTurnstileVerifier, type TurnstileVerifier } from "./turnstile";

export const WAITLIST_RETENTION_MS = 365 * 24 * 60 * 60_000;

export interface WaitlistRow {
  id: string;
  email: string;
  role: WaitlistRole | null;
  platforms: string[];
  source: string;
  consentAt: Date;
  createdAt: Date;
  invitedAt: Date | null;
  unsubscribedAt: Date | null;
}

export interface WaitlistStore {
  /** Add the entry unless the email is already on the list. Never changes an existing entry. */
  addIfNew(data: { email: string; role: WaitlistRole | null; platforms: string[]; consentAt: Date; source: string }): Promise<{ id: string } | null>;
  findById(id: string): Promise<WaitlistRow | null>;
  markUnsubscribed(id: string, now: Date): Promise<void>;
  /** Delete the entry and any invite not used yet. */
  remove(id: string): Promise<void>;
  /** Revoke the entry's open invites, store a new one and mark the entry invited, all at once. */
  recordInvite(id: string, data: { email: string; codeHash: string; joinedAt: Date }, now: Date): Promise<void>;
  /** Undo recordInvite when the email couldn't be sent. */
  undoInvite(id: string, codeHash: string, previousInvitedAt: Date | null): Promise<void>;
  purgeOlderThan(cutoff: Date): Promise<number>;
}

export interface WaitlistDeps {
  store: WaitlistStore;
  limiter: RateLimitStore;
  turnstile(): TurnstileVerifier;
  email(): EmailDriver;
  baseUrl(): string;
  /** Key for signing unsubscribe links. */
  secret(): string;
  now(): Date;
  /** Run work after the response (Next's after()); immediately in tests. */
  defer(work: () => Promise<unknown>): void | Promise<unknown>;
}

export function defaultWaitlistDeps(defer: WaitlistDeps["defer"]): WaitlistDeps {
  return {
    store: prismaWaitlistStore,
    limiter: prismaRateLimitStore,
    turnstile: () => getTurnstileVerifier(),
    email: () => getEmailDriver(),
    baseUrl: () => appBaseUrl(),
    secret: () => unsubscribeSecret(),
    now: () => new Date(),
    defer,
  };
}

const ROLE: Record<NonNullable<WaitlistJoinInput["role"]>, WaitlistRole> = {
  creator: "CREATOR",
  manager: "MANAGER",
  agency: "AGENCY",
  other: "OTHER",
};

// ── Unsubscribe links ──────────────────────────────────────────────────────

/** Derived from AUTH_SECRET, so no new secret is needed; changing AUTH_SECRET retires old links. */
export function unsubscribeSecret(env: Record<string, string | undefined> = process.env): string {
  const base = env.AUTH_SECRET?.trim();
  if (!base) throw new Error("AUTH_SECRET must be set to sign unsubscribe links");
  return createHmac("sha256", base).update("vywal:waitlist-unsubscribe:v1").digest("hex");
}

export function unsubscribeSignature(secret: string, entryId: string): string {
  return createHmac("sha256", secret).update(entryId).digest("base64url");
}

export function signatureMatches(secret: string, entryId: string, signature: unknown): boolean {
  if (typeof signature !== "string" || signature.length > 64) return false;
  const expected = Buffer.from(unsubscribeSignature(secret, entryId));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const unsubscribeLink = (baseUrl: string, secret: string, entryId: string) =>
  `${baseUrl}/unsubscribe?id=${encodeURIComponent(entryId)}&t=${unsubscribeSignature(secret, entryId)}`;

/** RFC 8058 one-click unsubscribe, which Gmail and Yahoo show as an "Unsubscribe" button. */
const unsubscribeHeaders = (baseUrl: string, secret: string, entryId: string) => ({
  "List-Unsubscribe": `<${baseUrl}/api/unsubscribe?id=${encodeURIComponent(entryId)}&t=${unsubscribeSignature(secret, entryId)}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

// ── Emails ─────────────────────────────────────────────────────────────────

export function waitlistConfirmationMessage(to: string, baseUrl: string, unsubscribe: string, headers: Record<string, string>): EmailMessage {
  const { html, text } = renderEmail({
    baseUrl,
    preheader: "We'll email you when your invite is ready.",
    heading: "You're on the list",
    paragraphs: [
      "Thanks for joining the Vywal waitlist. We're letting people in a few at a time while we test with YouTube and TikTok.",
      "We'll email this address when your invite is ready. Vywal is free during the beta.",
    ],
    note: "If you didn't ask to join, unsubscribe with the link below and we won't email you again.",
    unsubscribe,
  });
  return { to, link: unsubscribe, subject: "You're on the Vywal waitlist", text, html, headers };
}

export function inviteMessage(to: string, link: string, baseUrl: string, unsubscribe: string, headers: Record<string, string>): EmailMessage {
  const { html, text } = renderEmail({
    baseUrl,
    preheader: "Create your Vywal account with this link.",
    heading: "Your invite is ready",
    paragraphs: [
      "You asked for early access to Vywal, and your spot is ready.",
      "Create your account with the button below, using Google or this email address. Vywal is free during the beta.",
    ],
    button: { href: link, label: "Create my account" },
    note: "The link works once. If you didn't ask to join Vywal, ignore this email.",
    unsubscribe,
  });
  return { to, link, subject: "Your Vywal invite is ready", text, html, headers };
}

async function send(deps: WaitlistDeps, message: () => EmailMessage, what: string): Promise<boolean> {
  try {
    await deps.email().send(message());
    return true;
  } catch (e) {
    console.error(`waitlist email failed: ${what}`, { error: e instanceof Error ? e.name : "unknown" });
    return false;
  }
}

// ── Join ───────────────────────────────────────────────────────────────────

export type WaitlistFieldErrors = Partial<Record<"email" | "role" | "platforms", string>>;

export type JoinResult =
  | { ok: true; email: string }
  | { ok: false; error: "invalid_input"; fieldErrors: WaitlistFieldErrors }
  | { ok: false; error: "bot_check" }
  | { ok: false; error: "rate_limited" }
  | { ok: false; error: "unavailable" };

export async function joinWaitlist(deps: WaitlistDeps, input: unknown, turnstileToken: string, ip: string): Promise<JoinResult> {
  const parsed = waitlistJoinSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: WaitlistFieldErrors = {};
    for (const i of parsed.error.issues) {
      const k = i.path[0] as keyof WaitlistFieldErrors;
      if (k && !fieldErrors[k]) fieldErrors[k] = i.message;
    }
    return { ok: false, error: "invalid_input", fieldErrors };
  }
  const { email, role, platforms } = parsed.data;

  const check = await deps.turnstile().verify(turnstileToken, ip);
  if (check === "error") return { ok: false, error: "unavailable" };
  if (check === "fail") return { ok: false, error: "bot_check" };

  const now = deps.now();
  if (!(await allowAttempt(deps.limiter, "waitlist", { ip, email }, now))) return { ok: false, error: "rate_limited" };

  await deps.store.purgeOlderThan(new Date(now.getTime() - WAITLIST_RETENTION_MS));
  const created = await deps.store.addIfNew({ email, role: role ? ROLE[role] : null, platforms, consentAt: now, source: "landing" });
  if (created) {
    // After the response, so the time taken doesn't say whether the email was new.
    await deps.defer(async () => {
      const base = deps.baseUrl();
      const secret = deps.secret();
      await send(
        deps,
        () => waitlistConfirmationMessage(email, base, unsubscribeLink(base, secret, created.id), unsubscribeHeaders(base, secret, created.id)),
        "confirmation",
      );
    });
  }
  return { ok: true, email };
}

// ── Unsubscribe ────────────────────────────────────────────────────────────

export type UnsubscribeResult = { ok: true } | { ok: false; error: "invalid_link" };

/** Check a link before showing the unsubscribe page. Says nothing about the entry itself. */
export function unsubscribeLinkIsValid(deps: Pick<WaitlistDeps, "secret">, id: unknown, signature: unknown): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 64 && signatureMatches(deps.secret(), id, signature);
}

/**
 * Unsubscribe (and, if asked, delete the entry). A valid link for an entry that's already gone
 * still succeeds: the person's wish is met either way.
 */
export async function unsubscribe(
  deps: Pick<WaitlistDeps, "store" | "secret" | "now">,
  id: unknown,
  signature: unknown,
  { remove = false }: { remove?: boolean } = {},
): Promise<UnsubscribeResult> {
  if (!unsubscribeLinkIsValid(deps, id, signature)) return { ok: false, error: "invalid_link" };
  const entryId = id as string;
  const entry = await deps.store.findById(entryId);
  if (!entry) return { ok: true };
  if (remove) await deps.store.remove(entryId);
  else if (!entry.unsubscribedAt) await deps.store.markUnsubscribed(entryId, deps.now());
  return { ok: true };
}

// ── Invite (admin) ─────────────────────────────────────────────────────────

export type InviteResult =
  | { ok: true; email: string }
  | { ok: false; error: "not_found" | "unsubscribed" | "email_failed" };

/**
 * Invite one waitlist entry: a new single-use code (any older open one is revoked), the entry
 * marked invited, and the invite email. If the email can't be sent, all of it is undone so the
 * admin can simply try again.
 */
export async function inviteFromWaitlist(deps: Pick<WaitlistDeps, "store" | "email" | "baseUrl" | "secret" | "now">, entryId: string): Promise<InviteResult> {
  const entry = await deps.store.findById(entryId);
  if (!entry) return { ok: false, error: "not_found" };
  if (entry.unsubscribedAt) return { ok: false, error: "unsubscribed" };

  const previousInvitedAt = entry.invitedAt;
  const { code, codeHash } = newInviteCode();
  await deps.store.recordInvite(entry.id, { email: entry.email, codeHash, joinedAt: entry.createdAt }, deps.now());
  const base = deps.baseUrl();
  const secret = deps.secret();
  try {
    await deps
      .email()
      .send(inviteMessage(entry.email, inviteLink(base, code), base, unsubscribeLink(base, secret, entry.id), unsubscribeHeaders(base, secret, entry.id)));
  } catch (e) {
    console.error("invite email failed", { error: e instanceof Error ? e.name : "unknown" });
    await deps.store.undoInvite(entry.id, codeHash, previousInvitedAt);
    return { ok: false, error: "email_failed" };
  }
  return { ok: true, email: entry.email };
}

// ── Export (admin) ─────────────────────────────────────────────────────────

export type WaitlistStatus = "waiting" | "invited" | "unsubscribed";

export const statusOf = (row: Pick<WaitlistRow, "invitedAt" | "unsubscribedAt">): WaitlistStatus =>
  row.unsubscribedAt ? "unsubscribed" : row.invitedAt ? "invited" : "waiting";

/**
 * One CSV cell: always quoted, quotes doubled, and a leading = + - @ tab or return neutralised
 * with an apostrophe, so a spreadsheet never runs a cell as a formula.
 */
export function csvCell(value: string | null | undefined): string {
  let v = value ?? "";
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

export function waitlistCsv(rows: WaitlistRow[]): string {
  const iso = (d: Date | null) => (d ? d.toISOString() : "");
  const header = ["email", "role", "platforms", "source", "status", "joined_at", "consent_at", "invited_at", "unsubscribed_at"];
  const lines = rows.map((r) =>
    [
      r.email,
      r.role?.toLowerCase() ?? "",
      r.platforms.join(" "),
      r.source,
      statusOf(r),
      iso(r.createdAt),
      iso(r.consentAt),
      iso(r.invitedAt),
      iso(r.unsubscribedAt),
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}

// ── The real store ─────────────────────────────────────────────────────────

const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

const ROW_SELECT = {
  id: true,
  email: true,
  role: true,
  platforms: true,
  source: true,
  consentAt: true,
  createdAt: true,
  invitedAt: true,
  unsubscribedAt: true,
} as const;

export const prismaWaitlistStore: WaitlistStore = {
  async addIfNew(data) {
    try {
      return await prisma.waitlistEntry.create({ data, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) return null;
      throw e;
    }
  },
  findById: (id) => prisma.waitlistEntry.findUnique({ where: { id }, select: ROW_SELECT }),
  async markUnsubscribed(id, now) {
    await prisma.waitlistEntry.updateMany({ where: { id, unsubscribedAt: null }, data: { unsubscribedAt: now } });
  },
  async remove(id) {
    await prisma.$transaction([
      prisma.invite.deleteMany({ where: { waitlistEntryId: id, usedAt: null } }),
      prisma.waitlistEntry.deleteMany({ where: { id } }),
    ]);
  },
  async recordInvite(id, { email, codeHash, joinedAt }, now) {
    await prisma.$transaction([
      prisma.invite.updateMany({ where: { waitlistEntryId: id, usedAt: null, revokedAt: null }, data: { revokedAt: now } }),
      prisma.invite.create({ data: { email, codeHash, waitlistEntryId: id, waitlistJoinedAt: joinedAt } }),
      prisma.waitlistEntry.update({ where: { id }, data: { invitedAt: now } }),
    ]);
  },
  async undoInvite(id, codeHash, previousInvitedAt) {
    await prisma.$transaction([
      prisma.invite.deleteMany({ where: { codeHash, usedAt: null } }),
      prisma.waitlistEntry.updateMany({ where: { id }, data: { invitedAt: previousInvitedAt } }),
    ]);
  },
  async purgeOlderThan(cutoff) {
    const r = await prisma.waitlistEntry.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return r.count;
  },
};

/** Admin list and export. Newest first. */
export async function listWaitlist(take = 5000): Promise<WaitlistRow[]> {
  return prisma.waitlistEntry.findMany({ orderBy: { createdAt: "desc" }, take, select: ROW_SELECT });
}
