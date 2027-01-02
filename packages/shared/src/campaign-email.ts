/**
 * Builds an admin campaign email (/admin/emails). Pure string code, so the Compose preview, the
 * "Send test to me" action and the worker all produce the same email.
 *
 * Every campaign email carries, in the footer: why the person got it, who sent it, and a one-click
 * unsubscribe link (the List-Unsubscribe headers are added by whoever sends it).
 */
import { renderEmail } from "./email-layout";
import { emailParagraphs, type EmailTemplateKey } from "./schemas";

/** The sender line in every campaign footer. */
export const CAMPAIGN_SENDER = "Kolawole Adetola (Vywal), Nigeria";

export type CampaignRecipientKind = "WAITLIST" | "USER";

/** Why this person got the email, by who they are. */
export function campaignReason(kind: CampaignRecipientKind, isAdmin = false): string {
  if (kind === "WAITLIST") return "You're getting this because you joined the Vywal waitlist.";
  if (isAdmin) return "You're getting this because you're a Vywal admin.";
  return "You're getting this because you turned on product updates in your Vywal settings.";
}

export interface CampaignContent {
  template: EmailTemplateKey;
  subject: string;
  preheader: string;
  body: string;
  buttonLabel?: string | null;
  buttonUrl?: string | null;
}

export interface CampaignRender {
  baseUrl: string;
  unsubscribe: string;
  reason: string;
  /** BETA_INVITE only: this recipient's single-use invite link. */
  inviteLink?: string;
}

export const DEFAULT_INVITE_LABEL = "Create my account";

export function buildCampaignEmail(c: CampaignContent, r: CampaignRender): { subject: string; html: string; text: string; link: string } {
  const paragraphs = emailParagraphs(c.body);
  const button =
    c.template === "BETA_INVITE"
      ? { href: r.inviteLink ?? `${r.baseUrl}/login?mode=signup`, label: c.buttonLabel || DEFAULT_INVITE_LABEL }
      : c.template === "ANNOUNCEMENT" && c.buttonLabel && c.buttonUrl
        ? { href: c.buttonUrl, label: c.buttonLabel }
        : undefined;
  const { html, text } = renderEmail({
    baseUrl: r.baseUrl,
    preheader: c.preheader || paragraphs[0]?.slice(0, 140) || c.subject,
    heading: c.subject,
    paragraphs,
    button,
    note: c.template === "BETA_INVITE" ? "The link works once. If you didn't ask to join Vywal, ignore this email." : undefined,
    unsubscribe: r.unsubscribe,
    reason: r.reason,
    sender: CAMPAIGN_SENDER,
  });
  return { subject: c.subject, html, text, link: button?.href ?? r.unsubscribe };
}
