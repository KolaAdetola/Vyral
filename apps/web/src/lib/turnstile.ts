/**
 * Cloudflare Turnstile: proves the waitlist form was sent by a person, not a script. The widget on
 * the landing page (NEXT_PUBLIC_TURNSTILE_SITE_KEY) puts a one-time token in the form; this checks
 * it with Cloudflare (TURNSTILE_SECRET_KEY) before anything is stored.
 *
 * Drivers, like email.ts:
 *  - cloudflare: the real siteverify call. Picked whenever TURNSTILE_SECRET_KEY is set.
 *  - skip:       no secret in development or tests: every token passes, so the form works with no
 *                Cloudflare account. It refuses to run in production, so a missing key fails closed.
 * Only the outcome is logged, never the token or Cloudflare's response body.
 */
import { isProduction } from "@vywal/shared/server";

type Env = Record<string, string | undefined>;

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The widget is rendered with this action; a token minted for another action is refused. */
export const TURNSTILE_ACTION = "waitlist";

/** pass: a person. fail: the token is missing, reused, expired or from a bot. error: Cloudflare didn't answer. */
export type TurnstileOutcome = "pass" | "fail" | "error";

export interface TurnstileVerifier {
  readonly name: "cloudflare" | "skip";
  verify(token: string, ip: string): Promise<TurnstileOutcome>;
}

export class TurnstileConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TurnstileConfigError";
  }
}

export function cloudflareVerifier(secret: string, fetchImpl: typeof fetch = fetch): TurnstileVerifier {
  return {
    name: "cloudflare",
    async verify(token, ip) {
      // Cloudflare's tokens are at most 2048 characters; anything else is not worth a round trip.
      if (!token || token.length > 2048) return "fail";
      const body = new URLSearchParams({ secret, response: token });
      if (ip && ip !== "unknown") body.set("remoteip", ip);
      try {
        const res = await fetchImpl(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(8_000) });
        if (!res.ok) return "error";
        const data = (await res.json()) as { success?: unknown; action?: unknown };
        return data.success === true && (data.action === undefined || data.action === TURNSTILE_ACTION) ? "pass" : "fail";
      } catch {
        return "error";
      }
    },
  };
}

export const skipVerifier: TurnstileVerifier = { name: "skip", verify: async () => "pass" };

export function getTurnstileVerifier(env: Env = process.env): TurnstileVerifier {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (secret) return cloudflareVerifier(secret);
  if (isProduction(env)) throw new TurnstileConfigError("TURNSTILE_SECRET_KEY is not set; the waitlist refuses to run without it in production");
  return skipVerifier;
}
