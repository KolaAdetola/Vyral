/**
 * Upload speed and failure rate (PHASES.md step 4), sent to Sentry as one span per upload attempt.
 * In Sentry, filter spans named "upload.video": the `outcome` attribute gives the failure rate,
 * `mbps` the speed. Nothing here carries file names, URLs or ids. A no-op when Sentry is off.
 */
import * as Sentry from "@sentry/nextjs";

export const UPLOAD_SPAN = "upload.video";

export type UploadOutcome = "ok" | "failed" | "offline";

export interface UploadAttempt {
  outcome: UploadOutcome;
  sizeBytes: number;
  /** Bytes sent in this attempt (parts already uploaded before a resume don't count). */
  bytesSent: number;
  resumed: boolean;
  startedAt: number;
  endedAt: number;
  /** navigator.connection.effectiveType where the browser has it ("4g", "3g"…). */
  connection?: string;
}

/** Pure: the attributes recorded on the span. */
export function uploadAttributes(a: UploadAttempt): Record<string, string | number | boolean> {
  const seconds = Math.max(0.001, (a.endedAt - a.startedAt) / 1000);
  const mb = a.bytesSent / (1024 * 1024);
  return {
    outcome: a.outcome,
    size_mb: round(a.sizeBytes / (1024 * 1024)),
    sent_mb: round(mb),
    seconds: round(seconds),
    // Megabits per second, the unit mobile networks are quoted in.
    mbps: round((mb * 8) / seconds),
    resumed: a.resumed,
    connection: a.connection ?? "unknown",
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

export function connectionType(): string | undefined {
  const c = (globalThis.navigator as (Navigator & { connection?: { effectiveType?: string } }) | undefined)?.connection;
  return c?.effectiveType;
}

export function reportUpload(a: UploadAttempt): void {
  try {
    const span = Sentry.startInactiveSpan({
      name: UPLOAD_SPAN,
      op: "upload",
      forceTransaction: true,
      startTime: a.startedAt / 1000,
      attributes: uploadAttributes(a),
    });
    span.setStatus({ code: a.outcome === "ok" ? 1 : 2, message: a.outcome === "ok" ? "ok" : a.outcome });
    span.end(a.endedAt / 1000);
  } catch {
    // Monitoring must never break an upload.
  }
}
