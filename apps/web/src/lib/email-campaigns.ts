/**
 * Admin email campaigns, web side (/admin/emails). This file only counts recipients, records a
 * campaign and queues it: every campaign email is sent by the worker (apps/worker/src/jobs/
 * email-campaign.ts), in batches, under the daily cap. The one email sent from here is
 * "Send test to me", which goes to the signed-in admin only.
 *
 * Callers (server actions) check ADMIN_EMAILS first. Who may be emailed is decided by
 * resolveAudience in @vywal/db, the same code the worker re-checks with before each send.
 */
import {
  EMAIL_AUDIENCES,
  EMAIL_CAMPAIGN_JOB_OPTIONS,
  QUEUES,
  WAITLIST_AUDIENCES,
  buildCampaignEmail,
  campaignAudienceSchema,
  campaignReason,
  emailCampaignSchema,
  type EmailAudienceKey,
  type EmailCampaignInput,
  type EmailCampaignJobData,
} from "@vywal/shared";
import {
  adminEmails,
  appBaseUrl,
  emailHash,
  getEmailDriver,
  unsubscribeHeaders,
  unsubscribeLink,
  unsubscribeSecret,
  type EmailDriver,
} from "@vywal/shared/server";
import { maskEmail, prisma, resolveAudience, type AudienceRecipient, type AudienceResult, type CampaignAudience } from "@vywal/db";
import { audit, type AuditWriter } from "./admin-audit";
import { getQueue } from "./queue";

/** Over this many recipients, the admin types the count to confirm. */
export const CONFIRM_TYPED_OVER = 20;

export type FieldErrors = Partial<Record<keyof EmailCampaignInput | "form", string>>;

export interface CampaignDeps {
  resolve: (audience: CampaignAudience, opts: { singleEmail?: string; selectedIds?: string[] }) => Promise<AudienceResult>;
  /** Insert the campaign and one PENDING send per recipient, together. */
  create: (data: CampaignRecord, recipients: AudienceRecipient[]) => Promise<{ id: string }>;
  enqueue: (campaignId: string) => Promise<unknown>;
  audit: AuditWriter;
  email: () => EmailDriver;
  baseUrl: () => string;
  /** The admin's own user id, for the unsubscribe link in a test email. */
  userIdFor: (email: string) => Promise<string | null>;
  mask: (email: string) => string;
}

export interface CampaignRecord {
  subject: string;
  preheader: string;
  template: EmailCampaignInput["template"];
  audience: EmailCampaignInput["audience"];
  body: string;
  buttonLabel: string | null;
  buttonUrl: string | null;
  replyTo: string | null;
  createdBy: string;
  recipients: number;
}

export const defaultCampaignDeps = (): CampaignDeps => ({
  resolve: (audience, opts) => resolveAudience(prisma, audience, { hash: (e) => emailHash(e), adminEmails: adminEmails(), ...opts }),
  async create(data, recipients) {
    return prisma.$transaction(async (tx) => {
      const c = await tx.emailCampaign.create({ data, select: { id: true } });
      for (let i = 0; i < recipients.length; i += 500) {
        await tx.emailSend.createMany({
          data: recipients.slice(i, i + 500).map((r) => ({
            campaignId: c.id,
            recipientKind: r.kind,
            recipientId: r.id,
            emailHash: r.emailHash,
            maskedEmail: maskEmail(r.email),
          })),
          skipDuplicates: true,
        });
      }
      return c;
    });
  },
  enqueue: (campaignId) =>
    getQueue().enqueue<EmailCampaignJobData>(
      QUEUES.emailCampaign,
      { campaignId },
      { ...EMAIL_CAMPAIGN_JOB_OPTIONS, singletonKey: `campaign:${campaignId}` },
    ),
  audit,
  email: () => getEmailDriver(),
  baseUrl: () => appBaseUrl(),
  userIdFor: async (email) => (await prisma.user.findUnique({ where: { email }, select: { id: true } }))?.id ?? null,
  mask: maskEmail,
});

const AUDIENCE_ERRORS = {
  not_allowed: "That address isn't on the waitlist, hasn't turned on product updates and isn't an admin, so Vywal can't email it.",
  missing_address: "Enter the address to send to.",
  missing_selection: "Select at least one person.",
} as const;

function fieldErrors(issues: { path: (string | number)[]; message: string }[], skip: string[] = []): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) {
    const key = (String(i.path[0] ?? "form") as keyof FieldErrors) || "form";
    if (skip.includes(key)) continue;
    out[key] ??= i.message;
  }
  return out;
}

export type CountResult = { ok: true; count: number; kinds: { waitlist: number; users: number } } | { ok: false; errors: FieldErrors };

/** How many people an audience reaches right now, after every exclusion. */
export async function countRecipients(deps: Pick<CampaignDeps, "resolve">, raw: unknown): Promise<CountResult> {
  const parsed = campaignAudienceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues) };
  const input = parsed.data;
  const r = await deps.resolve(input.audience, { singleEmail: input.singleEmail, selectedIds: input.selectedIds });
  if (!r.ok) return { ok: false, errors: { [r.error === "missing_selection" ? "selectedIds" : "singleEmail"]: AUDIENCE_ERRORS[r.error] } };
  return {
    ok: true,
    count: r.recipients.length,
    kinds: {
      waitlist: r.recipients.filter((x) => x.kind === "WAITLIST").length,
      users: r.recipients.filter((x) => x.kind === "USER").length,
    },
  };
}

export type CreateResult = { ok: true; id: string; count: number } | { ok: false; errors: FieldErrors; count?: number };

/**
 * Record a campaign and queue it. `confirmedCount` is the number the admin saw (and typed, over 20)
 * in the confirm dialog: if the audience has changed since, nothing is created and the new count
 * comes back, so the admin always approves the exact number that will be sent.
 */
export async function createCampaign(deps: CampaignDeps, admin: string, raw: unknown, confirmedCount: unknown): Promise<CreateResult> {
  const parsed = emailCampaignSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues) };
  const c = parsed.data;

  const r = await deps.resolve(c.audience, { singleEmail: c.singleEmail, selectedIds: c.selectedIds });
  if (!r.ok) return { ok: false, errors: { [r.error === "missing_selection" ? "selectedIds" : "singleEmail"]: AUDIENCE_ERRORS[r.error] } };
  const recipients = r.recipients;
  if (!recipients.length)
    return { ok: false, errors: { audience: "Nobody is in this audience right now, so there's nothing to send." }, count: 0 };
  if (c.template === "BETA_INVITE" && recipients.some((x) => x.kind !== "WAITLIST")) {
    return { ok: false, errors: { template: "Beta invites go to waitlist members only. That address isn't on the waitlist." } };
  }
  if (typeof confirmedCount !== "number" || confirmedCount !== recipients.length) {
    return {
      ok: false,
      count: recipients.length,
      errors: {
        form: `The audience changed: it's now ${recipients.length} ${recipients.length === 1 ? "person" : "people"}. Check and send again.`,
      },
    };
  }

  const campaign = await deps.create(
    {
      subject: c.subject,
      preheader: c.preheader,
      template: c.template,
      audience: c.audience,
      body: c.body,
      buttonLabel: c.buttonLabel ?? null,
      buttonUrl: c.template === "ANNOUNCEMENT" ? (c.buttonUrl ?? null) : null,
      replyTo: c.replyTo ?? admin,
      createdBy: admin,
      recipients: recipients.length,
    },
    recipients,
  );
  await deps.audit(admin, "email.send", {
    target: campaign.id,
    meta: { audience: c.audience, template: c.template, count: recipients.length },
  });
  await deps.enqueue(campaign.id);
  return { ok: true, id: campaign.id, count: recipients.length };
}

export type TestResult = { ok: true; to: string } | { ok: false; errors: FieldErrors };

/** "Send test to me": the email exactly as a recipient would get it, sent to the signed-in admin only. */
export async function sendTest(deps: CampaignDeps, admin: string, raw: unknown): Promise<TestResult> {
  const fields = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const audience = (EMAIL_AUDIENCES as readonly unknown[]).includes(fields.audience)
    ? (fields.audience as EmailAudienceKey)
    : "WAITLIST_ALL";
  // The test goes to the admin, not the audience: check the content with a list audience standing in.
  const standIn = audience === "SINGLE" || audience === "SELECTED_WAITLIST" ? "WAITLIST_ALL" : audience;
  const parsed = emailCampaignSchema.safeParse({ ...fields, audience: standIn, singleEmail: undefined, selectedIds: undefined });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues) };
  const c = parsed.data;

  const kind = WAITLIST_AUDIENCES.has(audience) || c.template === "BETA_INVITE" ? "WAITLIST" : "USER";
  const base = deps.baseUrl();
  const userId = await deps.userIdFor(admin);
  const unsubscribe = userId ? unsubscribeLink(base, unsubscribeSecret(process.env, "user"), userId, "user") : `${base}/app/settings`;
  const message = buildCampaignEmail(c, {
    baseUrl: base,
    unsubscribe,
    reason: campaignReason(kind),
    // A test never creates a real invite: the button goes to the sign-up page instead.
    inviteLink: c.template === "BETA_INVITE" ? `${base}/login?mode=signup` : undefined,
  });
  try {
    await deps.email().send({
      to: admin,
      subject: `[Test] ${message.subject}`,
      html: message.html,
      text: message.text,
      link: message.link,
      headers: userId ? unsubscribeHeaders(base, unsubscribeSecret(process.env, "user"), userId, "user") : undefined,
      replyTo: c.replyTo ?? admin,
    });
  } catch (e) {
    console.error("admin: test email failed", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false, errors: { form: "The test email couldn't be sent. Check the email settings and try again." } };
  }
  await deps.audit(admin, "email.test", { meta: { template: c.template, audience } });
  return { ok: true, to: deps.mask(admin) };
}
