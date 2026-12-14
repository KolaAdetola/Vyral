import { PgBossQueue } from "@vywal/shared/server";

/** One queue per server process, reused across hot reloads in dev. Connects lazily via DIRECT_URL. */
const globalForQueue = globalThis as unknown as { vywalQueue?: PgBossQueue };
export function getQueue(): PgBossQueue {
  globalForQueue.vywalQueue ??= new PgBossQueue();
  return globalForQueue.vywalQueue;
}
