/**
 * Sends one admin email campaign (/admin/emails). The web app only creates the campaign and its
 * PENDING send records; every email leaves from here.
 *
 *  - One email at a time, `rate` a second (EMAIL_SEND_RATE, default 2), under Resend's API limit.
 *  - Each send record is claimed (PENDING to SENDING) before its email goes out, and finished as
 *    SENT, FAILED or SKIPPED after. A record is never sent twice: a retried or resumed run skips
 *    anything not PENDING, a claim left behind by a crashed run becomes FAILED "INTERRUPTED"
 *    (we can't know if it went out, so we don't risk a second copy), and Resend's Idempotency-Key
 *    backs that up for 24 hours.
 *  - Just before each email, the person is checked again: unsubscribed or opted out since the
 *    campaign was made means SKIPPED, never sent.
 *  - At the daily cap (EMAIL_DAILY_CAP, default 90 campaign emails per Lagos day) the campaign is
 *    PAUSED_CAP and a job is queued for 00:05 the next Lagos day, which carries on where this stopped.
 *  - Logs carry ids, counts and error codes. Never an address, a body or a provider response.
 */
import { buildCampaignEmail, campaignReason, type CampaignContent, type EmailCampaignJobData } from "@vywal/shared";
import { EmailConfigError, EmailSendError, type EmailDriver } from "@vywal/shared/server";
import type { Logger } from "./publish";

export interface CampaignForSend extends CampaignContent {
  id: string;
  status: "QUEUED" | "SENDING" | "PAUSED_CAP" | "DONE" | "FAILED";
  audience: string;
  replyTo: string | null;
}

export interface SendRecord {
  id: string;
  kind: "WAITLIST" | "USER";
  recipientId: string;
  emailHash: string;
}

export type SendOutcome = { status: "SENT"; at: Date } | { status: "FAILED" | "SKIPPED"; code: string };

export interface CampaignStore {
  campaign(id: string): Promise<CampaignForSend | null>;
  setStatus(id: string, status: CampaignForSend["status"], extra?: { resumeAt?: Date | null; sentAt?: Date }): Promise<void>;
  /** Claims older than `before` left SENDING by a run that died: mark them FAILED "INTERRUPTED". */
  failStaleClaims(id: string, before: Date): Promise<number>;
  nextPending(id: string, take: number): Promise<SendRecord[]>;
  /** PENDING to SENDING, only if still PENDING. False when another run got there first. */
  claim(sendId: string, at: Date): Promise<boolean>;
  /** Put a claimed record back to PENDING (a transient failure that will be retried). */
  release(sendId: string): Promise<void>;
  finish(sendId: string, outcome: SendOutcome): Promise<void>;
  /** Campaign emails SENT since `since`, across every campaign. */
  sentSince(since: Date): Promise<number>;
  /** The person's current address if they may still get this email, else null. */
  recheck(record: SendRecord, single: boolean): Promise<string | null>;
  /** Recount the campaign's sent, failed and skipped totals from its records. */
  refreshTotals(id: string): Promise<void>;
  /** Beta invites: create the single-use invite, as the per-row Invite does. */
  recordInvite(entryId: string, email: string, codeHash: string, now: Date): Promise<{ previousInvitedAt: Date | null }>;
  undoInvite(entryId: string, codeHash: string, previousInvitedAt: Date | null): Promise<void>;
}

export interface CampaignDeps {
  store: CampaignStore;
  email: () => EmailDriver;
  baseUrl: () => string;
  /** Signing keys for waitlist and user unsubscribe links (unsubscribeSecret in @vywal/shared/server). */
  links: {
    unsubscribe: (kind: "WAITLIST" | "USER", id: string) => string;
    headers: (kind: "WAITLIST" | "USER", id: string) => Record<string, string>;
  };
  newInvite: (baseUrl: string) => { link: string; codeHash: string };
  isAdminAddress: (email: string) => boolean;
  enqueueResume: (data: EmailCampaignJobData, startAfter: Date, key: string) => Promise<unknown>;
  cap: number;
  /** Emails a second. */
  rate: number;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: Logger;
}

const LAGOS_OFFSET = 60 * 60_000;
const DAY = 24 * 60 * 60_000;
/** A claim this old belongs to a run that died (a send takes seconds, the Resend timeout is 10s). */
export const STALE_CLAIM_MS = 5 * 60_000;
const BATCH = 25;
const RETRY_429 = 3;

/** Lagos midnight at the start of `now`'s Lagos day. */
export function lagosMidnight(now: Date): Date {
  const local = new Date(now.getTime() + LAGOS_OFFSET);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - LAGOS_OFFSET);
}

/** When a paused campaign carries on: 00:05 on the next Lagos day. */
export function nextResumeAt(now: Date): Date {
  return new Date(lagosMidnight(now).getTime() + DAY + 5 * 60_000);
}

function failureCode(e: unknown): string {
  if (e instanceof EmailSendError) return `HTTP_${e.status}`;
  if (e instanceof EmailConfigError) return "EMAIL_NOT_CONFIGURED";
  return "SEND_FAILED";
}

export function handleEmailCampaign(deps: CampaignDeps) {
  const { store, log } = deps;
  const interval = Math.ceil(1000 / Math.max(deps.rate, 0.1));

  return async function run(job: { id: string; data: EmailCampaignJobData }): Promise<void> {
    const id = job.data.campaignId;
    const campaign = await store.campaign(id);
    if (!campaign) return log.warn("campaign: not found", { campaignId: id });
    if (campaign.status === "DONE") return;

    const stale = await store.failStaleClaims(id, new Date(deps.now().getTime() - STALE_CLAIM_MS));
    if (stale) log.warn("campaign: interrupted sends marked failed", { campaignId: id, count: stale });
    await store.setStatus(id, "SENDING", { resumeAt: null });
    log.info("campaign: sending", { campaignId: id, jobId: job.id });

    const single = campaign.audience === "SINGLE";
    let sinceTotals = 0;

    for (;;) {
      const batch = await store.nextPending(id, BATCH);
      if (!batch.length) break;

      for (const record of batch) {
        const now = deps.now();
        if ((await store.sentSince(lagosMidnight(now))) >= deps.cap) {
          const resumeAt = nextResumeAt(now);
          await store.setStatus(id, "PAUSED_CAP", { resumeAt });
          await store.refreshTotals(id);
          await deps.enqueueResume({ campaignId: id }, resumeAt, `campaign:${id}:resume:${resumeAt.toISOString().slice(0, 10)}`);
          log.info("campaign: paused, daily cap reached", { campaignId: id, cap: deps.cap, resumeAt: resumeAt.toISOString() });
          return;
        }

        if (!(await store.claim(record.id, now))) continue;

        const address = await store.recheck(record, single);
        if (!address) {
          await store.finish(record.id, { status: "SKIPPED", code: "UNSUBSCRIBED" });
          continue;
        }

        const base = deps.baseUrl();
        let invite: { codeHash: string; previousInvitedAt: Date | null } | null = null;
        let inviteLink: string | undefined;
        if (campaign.template === "BETA_INVITE") {
          if (record.kind !== "WAITLIST") {
            await store.finish(record.id, { status: "SKIPPED", code: "NOT_ON_WAITLIST" });
            continue;
          }
          const made = deps.newInvite(base);
          inviteLink = made.link;
          const { previousInvitedAt } = await store.recordInvite(record.recipientId, address, made.codeHash, now);
          invite = { codeHash: made.codeHash, previousInvitedAt };
        }

        const message = buildCampaignEmail(campaign, {
          baseUrl: base,
          unsubscribe: deps.links.unsubscribe(record.kind, record.recipientId),
          reason: campaignReason(record.kind, record.kind === "USER" && deps.isAdminAddress(address)),
          inviteLink,
        });

        let outcome: SendOutcome | "retry" = "retry";
        for (let attempt = 1; outcome === "retry"; attempt++) {
          try {
            await deps.email().send({
              to: address,
              subject: message.subject,
              html: message.html,
              text: message.text,
              link: message.link,
              headers: deps.links.headers(record.kind, record.recipientId),
              replyTo: campaign.replyTo ?? undefined,
              idempotencyKey: `campaign:${id}:${record.emailHash}`,
            });
            outcome = { status: "SENT", at: deps.now() };
          } catch (e) {
            if (e instanceof EmailSendError && e.status === 429 && attempt < RETRY_429) {
              await deps.sleep(interval * 4);
              continue;
            }
            if (e instanceof EmailConfigError) {
              // Nothing can send until email is set up: put this one back and stop, without burning the list.
              if (invite) await store.undoInvite(record.recipientId, invite.codeHash, invite.previousInvitedAt);
              await store.release(record.id);
              await store.setStatus(id, "FAILED");
              await store.refreshTotals(id);
              log.warn("campaign: stopped, email is not configured", { campaignId: id });
              return;
            }
            outcome = { status: "FAILED", code: failureCode(e) };
          }
        }

        if (outcome.status !== "SENT" && invite) await store.undoInvite(record.recipientId, invite.codeHash, invite.previousInvitedAt);
        await store.finish(record.id, outcome);
        if (outcome.status === "FAILED") log.warn("campaign: send failed", { campaignId: id, send: record.id, code: outcome.code });

        if (++sinceTotals >= 10) {
          sinceTotals = 0;
          await store.refreshTotals(id);
        }
        await deps.sleep(interval);
      }
    }

    // Every claim this run made is finished or released by now, so a record still SENDING belongs
    // to a run that died (say, a crash just before a retry). Close it out rather than finish with it stuck.
    const stuck = await store.failStaleClaims(id, deps.now());
    if (stuck) log.warn("campaign: interrupted sends marked failed", { campaignId: id, count: stuck });
    await store.refreshTotals(id);
    await store.setStatus(id, "DONE", { sentAt: deps.now(), resumeAt: null });
    log.info("campaign: done", { campaignId: id });
  };
}
