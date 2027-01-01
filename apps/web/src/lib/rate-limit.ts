/**
 * Attempt limits for log in, sign up, password reset, verify-email resends and the waitlist, by IP
 * and by email.
 * Fixed windows counted in Postgres (AuthRateLimit), so they hold across serverless instances with
 * no extra service. Keys are SHA-256 hashes: no IP address or email is stored.
 */
import { createHash } from "node:crypto";
import { prisma } from "@vywal/db";

const MIN = 60_000;

export const AUTH_LIMITS = {
  login: { ip: { max: 30, windowMs: 15 * MIN }, email: { max: 10, windowMs: 15 * MIN } },
  signup: { ip: { max: 10, windowMs: 60 * MIN }, email: { max: 3, windowMs: 60 * MIN } },
  reset: { ip: { max: 10, windowMs: 60 * MIN }, email: { max: 3, windowMs: 60 * MIN } },
  verify: { ip: { max: 10, windowMs: 60 * MIN }, email: { max: 3, windowMs: 60 * MIN } },
  // The landing page's waitlist form. Same store, so it holds across serverless instances too.
  waitlist: { ip: { max: 10, windowMs: 60 * MIN }, email: { max: 3, windowMs: 60 * MIN } },
} as const;
export type AuthAction = keyof typeof AUTH_LIMITS;

export interface RateLimitStore {
  /** Count one attempt against `key` and return the count in the current window, this one included. */
  hit(key: string, windowMs: number, now: Date): Promise<number>;
}

export const rateLimitKey = (action: AuthAction, kind: "ip" | "email", value: string) =>
  createHash("sha256").update(`${action}:${kind}:${value.trim().toLowerCase()}`).digest("hex");

/**
 * Count this attempt by IP and (when known) by email. False when either is over its limit.
 * Both are always counted, so hammering one email from many IPs, or many emails from one IP, both stop.
 */
export async function allowAttempt(
  store: RateLimitStore,
  action: AuthAction,
  who: { ip: string; email?: string | null },
  now = new Date(),
): Promise<boolean> {
  const limits = AUTH_LIMITS[action];
  const checks = [store.hit(rateLimitKey(action, "ip", who.ip), limits.ip.windowMs, now).then((n) => n <= limits.ip.max)];
  if (who.email) {
    checks.push(
      store.hit(rateLimitKey(action, "email", who.email), limits.email.windowMs, now).then((n) => n <= limits.email.max),
    );
  }
  return (await Promise.all(checks)).every(Boolean);
}

const isUniqueViolation = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

/** Not a tenant table (no workspace), so the bare client is correct here. */
export const prismaRateLimitStore: RateLimitStore = {
  async hit(key, windowMs, now) {
    // Two first attempts at once can both try to create the row: the loser retries as an update.
    const upsert = () =>
      prisma.authRateLimit.upsert({
        where: { key },
        create: { key, windowStart: now, count: 1 },
        update: { count: { increment: 1 } },
      });
    const row = await upsert().catch((e) => (isUniqueViolation(e) ? upsert() : Promise.reject(e)));
    if (now.getTime() - row.windowStart.getTime() < windowMs) return row.count;

    // The window is over: start a new one. Only one concurrent caller wins the reset.
    const reset = await prisma.authRateLimit.updateMany({
      where: { key, windowStart: row.windowStart },
      data: { windowStart: now, count: 1 },
    });
    if (reset.count === 1) {
      // Now and then, drop counters nobody has touched for a day.
      if (Math.random() < 0.05) {
        await prisma.authRateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 24 * 60 * MIN) } } });
      }
      return 1;
    }
    return (await prisma.authRateLimit.findUnique({ where: { key } }))?.count ?? 1;
  },
};
