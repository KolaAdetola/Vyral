/**
 * Sentry on the server (route handlers, server components, server actions, the proxy). Off unless
 * SENTRY_DSN is set. Events are scrubbed before they leave (CLAUDE.md rule 2); no tracing on the
 * server, errors only.
 */
import * as Sentry from "@sentry/nextjs";
import { SENTRY_BASE_OPTIONS, scrubBreadcrumb, scrubEvent, scrubSpan, sentryEnvironment } from "@vywal/shared";

export function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    ...SENTRY_BASE_OPTIONS,
    dsn,
    environment: sentryEnvironment(process.env),
    // A fixed name, so the host's machine name is never sent.
    serverName: "vywal-web",
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeSendSpan: (span) => scrubSpan(span),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
  });
}

/** Errors thrown while rendering or handling a request. */
export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  if (process.env.SENTRY_DSN) return Sentry.captureRequestError(...args);
};
