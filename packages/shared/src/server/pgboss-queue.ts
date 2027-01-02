/**
 * pg-boss implementation of the Queue interface (CLAUDE.md rule 8). Server-only.
 * Connects through DIRECT_URL (port 5432): pg-boss needs LISTEN/NOTIFY and session-level
 * advisory locks, which the transaction pooler does not support.
 */
import { PgBoss, type SendOptions } from "pg-boss";
import { QUEUES, type JobOptions, type Queue, type QueueName } from "../queue";
import { mockModeInfo } from "./drivers";

type Env = Record<string, string | undefined>;

/**
 * Mock mode (PLATFORM_DRIVER=mock or STORAGE_DRIVER=local) uses its own queues. A local mock worker
 * pointed at the live database would otherwise take live jobs and "publish" them to the fake
 * platforms, saving fake results on real posts (it happened in December 2026). With the prefix, a
 * mock worker only ever sees jobs a mock web app queued, and the real worker never sees those.
 */
export const MOCK_QUEUE_PREFIX = "mock.";

/** The pg-boss queue that carries this logical queue under these drivers. Pure, so it is unit-tested. */
export function queueNameFor(name: QueueName, env: Env = process.env): string {
  return mockModeInfo(env).active ? `${MOCK_QUEUE_PREFIX}${name}` : name;
}

/**
 * Publish jobs use the `exclusive` policy: at most one queued-or-active job per singletonKey, so
 * enqueueing the same target twice is a no-op (CLAUDE.md rule 5). Retries keep the same job.
 */
const QUEUE_POLICIES: Record<QueueName, "standard" | "exclusive"> = {
  [QUEUES.publish]: "exclusive",
  [QUEUES.metrics]: "exclusive",
  [QUEUES.refreshTokens]: "exclusive",
  [QUEUES.emailCampaign]: "exclusive",
};

/** Map our queue-agnostic options onto pg-boss's. Pure, so it is unit-tested. */
export function toPgBossOptions(opts: JobOptions = {}): SendOptions {
  const out: SendOptions = {};
  if (opts.singletonKey !== undefined) out.singletonKey = opts.singletonKey;
  if (opts.retryLimit !== undefined) out.retryLimit = opts.retryLimit;
  if (opts.retryDelaySec !== undefined) out.retryDelay = opts.retryDelaySec;
  if (opts.retryBackoff !== undefined) out.retryBackoff = opts.retryBackoff;
  if (opts.startAfter !== undefined) out.startAfter = opts.startAfter;
  return out;
}

export class PgBossQueue implements Queue {
  private readonly boss: PgBoss;
  private readonly env: Env;
  private started: Promise<void> | undefined;

  constructor(connectionString: string | undefined = process.env.DIRECT_URL, env: Env = process.env) {
    this.env = env;
    if (!connectionString) throw new Error("DIRECT_URL is not set (pg-boss needs the direct connection)");
    if (/:6543\b|pgbouncer=true/.test(connectionString)) {
      throw new Error("pg-boss must use DIRECT_URL (port 5432), not the transaction pooler");
    }
    this.boss = new PgBoss(connectionString);
    // Log the message only: pg-boss errors can include SQL, never job payloads with tokens.
    this.boss.on("error", (e: Error) => console.error("[queue] pg-boss error:", e.message));
  }

  /** Idempotent: safe to call from every request in a serverless function. */
  start(): Promise<void> {
    this.started ??= (async () => {
      await this.boss.start();
      for (const name of Object.values(QUEUES)) {
        await this.boss.createQueue(this.nameFor(name), { policy: QUEUE_POLICIES[name] });
      }
    })();
    return this.started;
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    await this.boss.stop();
    this.started = undefined;
  }

  async enqueue<T extends object>(name: QueueName, data: T, opts?: JobOptions) {
    await this.start();
    return this.boss.send(this.nameFor(name), data, toPgBossOptions(opts));
  }

  async work<T extends object>(
    name: QueueName,
    handler: (job: { id: string; data: T }) => Promise<void>,
  ): Promise<void> {
    await this.start();
    // batchSize 1: one job per handler call, so one failure never fails another target's job.
    await this.boss.work<T>(this.nameFor(name), { batchSize: 1 }, async ([job]) => {
      if (job) await handler({ id: job.id, data: job.data });
    });
  }

  /** The pg-boss queue name actually used: prefixed in mock mode (see MOCK_QUEUE_PREFIX). */
  nameFor(name: QueueName): string {
    return queueNameFor(name, this.env);
  }
}
