"use server";

/**
 * Admin-only actions on the waitlist. Each one checks ADMIN_EMAILS again on the server (a server
 * action is a public endpoint, whatever page it sits on). Invite codes are shown once and never logged.
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@vywal/db";
import { requireAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";
import { countRecipients, createCampaign, defaultCampaignDeps } from "@/lib/email-campaigns";
import { appBaseUrl, getEmailDriver } from "@/lib/email";
import { inviteLink, newInviteCode } from "@/lib/invites";
import { inviteFromWaitlist, prismaWaitlistStore, unsubscribeSecret } from "@/lib/waitlist";

export interface AdminActionState {
  ok?: boolean;
  message?: string;
  /** A new invite link, shown once to the admin who made it. */
  link?: string;
}

const INVITE_ERRORS = {
  not_found: "That entry is no longer on the waitlist.",
  unsubscribed: "They unsubscribed, so we can't email them an invite.",
  email_failed: "The invite email couldn't be sent. Nothing was changed; try again in a minute.",
} as const;

export async function inviteEntryAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const admin = await requireAdmin();
  const id = String(form.get("id") ?? "");
  const r = await inviteFromWaitlist(
    { store: prismaWaitlistStore, email: () => getEmailDriver(), baseUrl: () => appBaseUrl(), secret: () => unsubscribeSecret(), now: () => new Date() },
    id,
  );
  // Who did what, never to whom: the audit line carries the entry id only.
  await audit(admin, "waitlist.invite", { target: id, meta: { ok: r.ok } });
  revalidatePath("/admin/waitlist");
  return r.ok ? { ok: true, message: `Invite sent to ${r.email}.` } : { ok: false, message: INVITE_ERRORS[r.error] };
}

/** A code that isn't tied to an email, for inviting someone by hand (a DM, a call). Single use. */
export async function createInviteCodeAction(): Promise<AdminActionState> {
  const admin = await requireAdmin();
  const { code, codeHash } = newInviteCode();
  await prisma.invite.create({ data: { codeHash } });
  await audit(admin, "waitlist.invite_code");
  revalidatePath("/admin/waitlist");
  return { ok: true, link: inviteLink(appBaseUrl(), code) };
}

// ── Invite selected: a Beta-invite campaign, sent by the worker ─────────────

/** The invite email's default words, as the per-row invite sends them. */
const BULK_INVITE = {
  subject: "Your Vywal invite is ready",
  preheader: "Create your Vywal account with this link.",
  body: "You asked for early access to Vywal, and your spot is ready.\n\nCreate your account with the button below, using Google or this email address. Vywal is free during the beta.",
} as const;

const selected = (ids: unknown): string[] =>
  Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64).slice(0, 500) : [];

/** How many of the selected people can be invited now (not unsubscribed, not suppressed). */
export async function countSelectedAction(ids: unknown): Promise<{ count?: number; error?: string }> {
  await requireAdmin();
  const r = await countRecipients(defaultCampaignDeps(), { audience: "SELECTED_WAITLIST", selectedIds: selected(ids) });
  return r.ok ? { count: r.count } : { error: Object.values(r.errors)[0] ?? "Check the selection." };
}

export async function inviteSelectedAction(
  ids: unknown,
  confirmedCount: unknown,
): Promise<{ id?: string; error?: string; count?: number }> {
  const admin = await requireAdmin();
  const r = await createCampaign(
    defaultCampaignDeps(),
    admin,
    { audience: "SELECTED_WAITLIST", template: "BETA_INVITE", ...BULK_INVITE, selectedIds: selected(ids) },
    confirmedCount,
  );
  if (!r.ok) return { error: Object.values(r.errors)[0] ?? "Check the selection.", count: r.count };
  revalidatePath("/admin/waitlist");
  revalidatePath("/admin/emails");
  return { id: r.id };
}
