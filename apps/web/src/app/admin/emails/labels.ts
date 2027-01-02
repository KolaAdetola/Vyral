/** Words for campaign audiences, templates and statuses, shared by Compose, Sent and the detail page. */
import type { EmailAudienceKey, EmailTemplateKey } from "@vywal/shared";

export const AUDIENCE_LABEL: Record<EmailAudienceKey, string> = {
  WAITLIST_NOT_INVITED: "Waitlist: not invited yet",
  WAITLIST_ALL: "Waitlist: everyone",
  PRODUCT_UPDATES: "Users who opted in to product updates",
  SINGLE: "A single address",
  SELECTED_WAITLIST: "Selected waitlist members",
};

export const TEMPLATE_LABEL: Record<EmailTemplateKey, string> = {
  BETA_INVITE: "Beta invite",
  ANNOUNCEMENT: "Announcement",
  PLAIN: "Plain message",
};

export const STATUS_LABEL: Record<string, string> = {
  QUEUED: "Queued",
  SENDING: "Sending",
  PAUSED_CAP: "Paused, cap reached",
  DONE: "Sent",
  FAILED: "Stopped",
};

/** Today's campaign sends against the daily cap (Lagos day), in words. */
export function quotaText({ sent, cap }: { sent: number; cap: number }): string {
  const n = (x: number) => x.toLocaleString("en-GB");
  if (sent >= cap) return `Today's cap of ${n(cap)} campaign emails is used (${n(sent)} sent). Anything new waits until 00:05 tomorrow, Lagos time.`;
  return `Today: ${n(sent)} of ${n(cap)} campaign emails sent (Lagos time). Anything over the cap waits for tomorrow.`;
}
