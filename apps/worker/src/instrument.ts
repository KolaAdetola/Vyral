/**
 * Sentry for the worker. Imported first in index.ts so it starts before anything else. Off unless
 * SENTRY_DSN is set. Errors only, no tracing; every event is scrubbed (CLAUDE.md rule 2), and job
 * reports carry ids and error types, never tokens or platform bodies.
 */
import * as Sentry from "@sentry/node";
import { SENTRY_BASE_OPTIONS, scrubBreadcrumb, scrubEvent, sentryEnvironment } from "@vywal/shared";

export const sentryEnabled = Boolean(process.env.SENTRY_DSN);

if (sentryEnabled) {
  Sentry.init({
    ...SENTRY_BASE_OPTIONS,
    dsn: process.env.SENTRY_DSN,
    environment: sentryEnvironment(process.env),
    // A fixed name, so the host's machine name is never sent.
    serverName: "vywal-worker",
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
  });
}

/** A job failed for a reason we didn't expect (not a known platform error). Ids only. */
export function reportJobError(error: unknown, context: { job: string; errorType?: string; [id: string]: unknown }): void {
  if (!sentryEnabled) return;
  const { job, errorType, ...ids } = context;
  Sentry.captureException(error, { tags: { job, errorType: errorType ?? "UNKNOWN" }, extra: ids });
}

/** Send what's buffered before the process exits. */
export async function flushSentry(): Promise<void> {
  if (sentryEnabled) await Sentry.flush(2000).catch(() => false);
}
