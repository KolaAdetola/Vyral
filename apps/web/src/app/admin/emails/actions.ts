"use server";

/**
 * Admin-only actions for /admin/emails. Each checks ADMIN_EMAILS again on the server (a server
 * action is a public endpoint, whatever page it sits on). Sending only records and queues the
 * campaign: the worker sends every email. The test goes to the signed-in admin alone.
 */
import { revalidatePath } from "next/cache";
import { EMAIL_CAMPAIGN_JOB_OPTIONS, QUEUES, type EmailCampaignJobData } from "@vywal/shared";
import { prisma } from "@vywal/db";
import { requireAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";
import { countRecipients, createCampaign, defaultCampaignDeps, sendTest, type FieldErrors } from "@/lib/email-campaigns";
import { getQueue } from "@/lib/queue";

export async function countAction(raw: unknown): Promise<{ count?: number; errors?: FieldErrors }> {
  await requireAdmin();
  const r = await countRecipients(defaultCampaignDeps(), raw);
  return r.ok ? { count: r.count } : { errors: r.errors };
}

export async function testAction(raw: unknown): Promise<{ to?: string; errors?: FieldErrors }> {
  const admin = await requireAdmin();
  const r = await sendTest(defaultCampaignDeps(), admin, raw);
  return r.ok ? { to: r.to } : { errors: r.errors };
}

export async function sendAction(raw: unknown, confirmedCount: unknown): Promise<{ id?: string; count?: number; errors?: FieldErrors }> {
  const admin = await requireAdmin();
  const r = await createCampaign(defaultCampaignDeps(), admin, raw, confirmedCount);
  if (!r.ok) return { errors: r.errors, count: r.count };
  revalidatePath("/admin/emails");
  return { id: r.id, count: r.count };
}

/** Carry on a campaign that stopped (email wasn't set up) or was paused by the cap, now. */
export async function resumeAction(id: unknown): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  if (typeof id !== "string" || !id || id.length > 64) return { ok: false, message: "That campaign wasn't found." };
  const c = await prisma.emailCampaign.findUnique({ where: { id }, select: { status: true } });
  if (!c) return { ok: false, message: "That campaign wasn't found." };
  if (c.status !== "FAILED" && c.status !== "PAUSED_CAP") return { ok: false, message: "It's already sending or finished." };
  const pending = await prisma.emailSend.count({ where: { campaignId: id, status: "PENDING" } });
  if (!pending) return { ok: false, message: "Nothing is left to send." };
  await prisma.emailCampaign.update({ where: { id }, data: { status: "QUEUED" } });
  await getQueue().enqueue<EmailCampaignJobData>(
    QUEUES.emailCampaign,
    { campaignId: id },
    { ...EMAIL_CAMPAIGN_JOB_OPTIONS, singletonKey: `campaign:${id}:resume:${Date.now()}` },
  );
  await audit(admin, "email.resume", { target: id, meta: { count: pending } });
  revalidatePath(`/admin/emails/${id}`);
  return { ok: true, message: `Queued. The worker will carry on with the ${pending} left, still within the daily cap.` };
}
