/**
 * The queue sits behind this interface so pg-boss can be swapped for BullMQ + Redis later
 * without touching the web app or the worker's job handlers.
 */
export const QUEUES = {
  publish: "publish-target",
  metrics: "fetch-metrics",
  refreshTokens: "refresh-tokens",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface PublishJobData {
  postTargetId: string;
  workspaceId: string;
}

export interface MetricsJobData {
  postTargetId: string;
  workspaceId: string;
}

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
