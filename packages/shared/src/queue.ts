/**
 * The queue sits behind this interface so pg-boss can be swapped for BullMQ + Redis later
 * without touching the web app or the worker's job handlers.
 */
export const QUEUES = {
  publish: "publish-target",
  metrics: "fetch-metrics",
  refreshTokens: "refresh-tokens",
  emailCampaign: "email-campaign",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface PublishJobData {
  postTargetId: string;
  workspaceId: string;
}

export interface MetricsJobData {
  postTargetId: string;
  workspaceId: string;
  /** Index into METRICS_SCHEDULE_MS. Absent for a one-off refresh, which schedules nothing. */
  step?: number;
}

/**
 * When metrics snapshots are taken, measured from the moment the post went live. Each job queues
 * the next one before it fetches, so one failed fetch loses one snapshot, never the rest.
 */
export const METRICS_SCHEDULE_MS = [1, 6, 24, 72, 168, 336, 720].map((h) => h * 3_600_000);

/** A manual Refresh is allowed once per this window per post target. */
export const METRICS_REFRESH_WINDOW_MS = 15 * 60_000;

/** One key per target and snapshot: enqueueing the same snapshot twice is a no-op. */
export function metricsJobKey(postTargetId: string, step: number | "refresh", now = Date.now()): string {
  return step === "refresh"
    ? `metrics:${postTargetId}:refresh:${Math.floor(now / METRICS_REFRESH_WINDOW_MS)}`
    : `metrics:${postTargetId}:${step}`;
}

/** A failed fetch retries twice, 5 then 10 minutes later; after that the snapshot is skipped. */
export const METRICS_JOB_OPTIONS: JobOptions = {
  retryLimit: 2,
  retryDelaySec: 300,
  retryBackoff: true,
};

export interface JobOptions {
  /** Same key = same job, so a duplicate enqueue is a no-op. Use the target's idempotency key. */
  singletonKey?: string;
  retryLimit?: number;
  retryDelaySec?: number;
  /** Exponential backoff for transient errors. */
  retryBackoff?: boolean;
  /** Delayed jobs (scheduling, Phase 2). */
  startAfter?: Date;
}

export interface Queue {
  enqueue<T extends object>(name: QueueName, data: T, opts?: JobOptions): Promise<string | null>;
  work<T extends object>(
    name: QueueName,
    handler: (job: { id: string; data: T }) => Promise<void>,
  ): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Default retry policy for publish jobs: 5 attempts, exponential backoff starting at 30s. */
export const PUBLISH_JOB_OPTIONS: JobOptions = {
  retryLimit: 5,
  retryDelaySec: 30,
  retryBackoff: true,
};

/** One job per admin email campaign (/admin/emails). The worker sends its emails in order. */
export interface EmailCampaignJobData {
  campaignId: string;
}

/** A crashed run retries after a minute; sends already made are never repeated (EmailSend status). */
export const EMAIL_CAMPAIGN_JOB_OPTIONS: JobOptions = {
  retryLimit: 3,
  retryDelaySec: 60,
  retryBackoff: true,
};

/** Campaign emails a day (EMAIL_DAILY_CAP). Resend's free plan allows 100, and sign-in emails need some. */
export const EMAIL_DAILY_CAP_DEFAULT = 90;
/** Campaign emails a second (EMAIL_SEND_RATE), under Resend's API rate limit. */
export const EMAIL_SEND_RATE_DEFAULT = 2;

const positive = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
export const emailDailyCap = (env: Record<string, string | undefined> = process.env) =>
  Math.floor(positive(env.EMAIL_DAILY_CAP, EMAIL_DAILY_CAP_DEFAULT));
export const emailSendRate = (env: Record<string, string | undefined> = process.env) =>
  Math.min(positive(env.EMAIL_SEND_RATE, EMAIL_SEND_RATE_DEFAULT), 10);
