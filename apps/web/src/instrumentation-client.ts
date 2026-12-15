/**
 * Sentry in the browser. Off unless NEXT_PUBLIC_SENTRY_DSN is set (a DSN is public by design).
 * Every event goes through scrubEvent first: no tokens, cookies, bodies or URL query strings
 * (CLAUDE.md rule 2). Only upload spans are traced, for upload speed and failure rate.
 */
import * as Sentry from "@sentry/nextjs";
import { SENTRY_BASE_OPTIONS, scrubBreadcrumb, scrubEvent, scrubSpan, sentryEnvironment } from "@vywal/shared";
import { UPLOAD_SPAN } from "@/lib/upload-telemetry";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  try {
    Sentry.init({
      ...SENTRY_BASE_OPTIONS,
      dsn,
      environment: sentryEnvironment({
        NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
        NODE_ENV: process.env.NODE_ENV,
      }),
      // Every upload, no page loads: keeps within the free plan's span allowance.
      tracesSampler: ({ name }) => (name === UPLOAD_SPAN ? 1 : 0),
      beforeSend: (event) => scrubEvent(event),
      beforeSendSpan: (span) => scrubSpan(span),
      beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    });
  } catch {
    // Monitoring must never stop the app from loading.
  }
}

export const onRouterTransitionStart = dsn ? Sentry.captureRouterTransitionStart : undefined;
