/**
 * Publish spike helpers (PHASES.md step 1). Server-only.
 *
 * There is no auth until step 2, so the spike routes take workspaceId from the request and act as
 * the workspace's first admin. That is only acceptable because the routes are switched off unless
 * SPIKE_ENABLED=true outside production. Step 2 replaces this with the session + permission layer.
 */
import { prisma } from "@vywal/db";
import { PgBossQueue } from "@vywal/shared/server";
import type { ZodError } from "zod";

export function spikeEnabled(): boolean {
  return process.env.SPIKE_ENABLED === "true" && process.env.NODE_ENV !== "production";
}

export const notFound = () => new Response(null, { status: 404 });

export function badRequest(error: ZodError | string) {
  const message = typeof error === "string" ? error : (error.issues[0]?.message ?? "Invalid request");
  return Response.json({ error: message }, { status: 400 });
}

/** Stand-in for the signed-in user until Auth.js lands. */
export async function spikeActingUserId(workspaceId: string): Promise<string | null> {
  const m = await prisma.membership.findFirst({
    where: { workspaceId, role: "ADMIN" },
    orderBy: { createdAt: "asc" },
  });
  return m?.userId ?? null;
}

/** One queue per server process, reused across hot reloads in dev. */
const globalForQueue = globalThis as unknown as { vywalQueue?: PgBossQueue };
export function getQueue(): PgBossQueue {
  globalForQueue.vywalQueue ??= new PgBossQueue();
  return globalForQueue.vywalQueue;
}
