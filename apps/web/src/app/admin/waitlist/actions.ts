"use server";

/**
 * Admin-only actions on the waitlist. Each one checks ADMIN_EMAILS again on the server (a server
 * action is a public endpoint, whatever page it sits on). Invite codes are shown once and never logged.
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@vywal/db";
import { requireAdmin } from "@/lib/admin";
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
  console.info("admin: waitlist invite", { admin, entry: id, ok: r.ok });
  revalidatePath("/admin/waitlist");
  return r.ok ? { ok: true, message: `Invite sent to ${r.email}.` } : { ok: false, message: INVITE_ERRORS[r.error] };
}

/** A code that isn't tied to an email, for inviting someone by hand (a DM, a call). Single use. */
export async function createInviteCodeAction(): Promise<AdminActionState> {
  const admin = await requireAdmin();
  const { code, codeHash } = newInviteCode();
  await prisma.invite.create({ data: { codeHash } });
  console.info("admin: invite code created", { admin });
  revalidatePath("/admin/waitlist");
  return { ok: true, link: inviteLink(appBaseUrl(), code) };
}
