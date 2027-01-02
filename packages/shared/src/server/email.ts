/**
 * Sending email (sign-in links, waitlist and invite emails, admin campaigns). One interface, two drivers:
 *  - resend: Resend's HTTP API (RESEND_API_KEY, EMAIL_FROM). Picked whenever RESEND_API_KEY is set.
 *  - mock:   prints the subject and link to the server console. The default with no key, for
 *            no-cost mode (docs/NO_COST_MODE.md). It refuses to run in production, so a missing key
 *            fails loudly there instead of silently dropping users' emails.
 * Nothing logs a message body or the API key. Links are built from APP_URL, never the request's
 * Host header, so a forged Host can't point a reset link at another site.
 */
import { isProduction } from "./drivers";

type Env = Record<string, string | undefined>;

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The one link in the message. The mock driver prints it; the real one ignores it. */
  link: string;
  /** Extra headers, e.g. List-Unsubscribe on waitlist and invite emails. */
  headers?: Record<string, string>;
  /** Where replies go (admin campaigns: the admin's own address). */
  replyTo?: string;
  /**
   * Resend keeps this key for 24 hours and won't send a second email with it, so a retried
   * campaign job can't email the same person twice even if our own record was lost.
   */
  idempotencyKey?: string;
}

export interface EmailDriver {
  readonly name: "resend" | "mock";
  send(message: EmailMessage): Promise<void>;
}

/** Resend answered with an error. Only the HTTP status is kept: the body can echo the recipient. */
export class EmailSendError extends Error {
  constructor(readonly status: number) {
    super(`Resend refused the email (HTTP ${status})`);
    this.name = "EmailSendError";
  }
}

/** Email isn't set up, or the mock was picked in production. The UI says "try again later". */
export class EmailConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailConfigError";
  }
}

export function resendDriver(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): EmailDriver {
  return {
    name: "resend",
    async send({ to, subject, text, html, headers, replyTo, idempotencyKey }) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        // A fresh X-Entity-Ref-ID per email stops Gmail folding a new link into the old thread,
        // where it's easy to open the expired one.
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text,
          html,
          ...(replyTo ? { reply_to: replyTo } : {}),
          headers: { ...headers, "X-Entity-Ref-ID": crypto.randomUUID() },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      // Status only: the response body can echo the recipient and the message.
      if (!res.ok) throw new EmailSendError(res.status);
    },
  };
}

export const mockEmailDriver: EmailDriver = {
  name: "mock",
  async send({ to, subject, link }) {
    console.info(`[email:mock] to=${to} subject="${subject}"\n  ${link}`);
  },
};

export function getEmailDriver(env: Env = process.env): EmailDriver {
  const key = env.RESEND_API_KEY?.trim();
  if (key) {
    const from = env.EMAIL_FROM?.trim();
    if (!from) throw new EmailConfigError("EMAIL_FROM must be set when RESEND_API_KEY is set");
    return resendDriver(key, from);
  }
  if (isProduction(env)) {
    throw new EmailConfigError("RESEND_API_KEY is not set; the mock email driver refuses to run in production");
  }
  return mockEmailDriver;
}

/**
 * The site's own address for links in emails: APP_URL, else Vercel's production domain (set by
 * Vercel itself, not by the request), else in development AUTH_URL or localhost.
 */
export function appBaseUrl(env: Env = process.env): string {
  const configured = env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  if (isProduction(env)) throw new EmailConfigError("APP_URL must be set in production to build email links");
  return (env.AUTH_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}
