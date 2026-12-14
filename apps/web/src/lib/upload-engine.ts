/**
 * Resumable multipart upload engine (CLAUDE.md rule 6, PHASES.md step 4). Pure: no DOM, no fetch.
 * The browser wiring (XHR, navigator.onLine, timers) is injected, so this runs under Vitest.
 *
 * - Parts of `partSize` bytes, `parallel` (3) at a time.
 * - URLs are signed lazily in small batches and re-signed when stale or when storage says 403.
 * - Each part retries with exponential backoff and jitter, up to `maxRetries` failures.
 * - Offline: workers wait for the connection to come back, without using up retries.
 * - `done` parts (from a resume) are skipped.
 */
import { planParts, UPLOAD } from "@vywal/shared";

/** How a part upload failed. Only `fatal` stops the upload at once. */
export type PutFailure = "expired" | "network" | "retryable" | "fatal";

export class PutError extends Error {
  constructor(
    readonly kind: PutFailure,
    message: string,
  ) {
    super(message);
    this.name = "PutError";
  }
}

/** Thrown when the upload was cancelled through its AbortSignal. */
export class UploadCancelled extends Error {
  constructor() {
    super("Upload cancelled");
    this.name = "UploadCancelled";
  }
}

export interface EngineDeps {
  /** Signed PUT URLs for these parts. Errors with a 4xx `status` are final (e.g. the upload expired). */
  signParts(partNumbers: number[]): Promise<{ partNumber: number; url: string }[]>;
  /** PUT one part; report bytes sent so far. Reject with PutError to say how it failed. */
  putPart(url: string, partNumber: number, onBytes: (loaded: number) => void, signal: AbortSignal): Promise<void>;
  isOnline(): boolean;
  /** Resolves when the connection may be back (the engine re-checks isOnline). */
  waitForOnline(signal: AbortSignal): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
  random(): number;
}

export interface UploadJob {
  size: number;
  partSize?: number;
  /** Parts already stored (resume). */
  done?: Iterable<number>;
  parallel?: number;
  maxRetries?: number;
  /** Bytes stored so far, never going down. */
  onProgress?(uploadedBytes: number): void;
  /** True while waiting for the connection to come back. */
  onPause?(paused: boolean): void;
  onPartDone?(partNumber: number): void;
  signal?: AbortSignal;
}

/** Signed part URLs last 15 minutes; re-sign after 10 to leave room for a slow part. */
export const URL_FRESH_MS = 10 * 60 * 1000;
const MAX_BACKOFF_MS = 30_000;

/** 1 s, 2 s, 4 s, 8 s, 16 s... capped at 30 s, with ±25% jitter so parts don't retry in lockstep. */
export function backoffMs(failures: number, random: () => number): number {
  const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, failures - 1));
  return Math.round(base * (0.75 + random() * 0.5));
}

const httpStatus = (e: unknown) => (e as { status?: number }).status;

export async function runUpload(job: UploadJob, deps: EngineDeps): Promise<void> {
  const plan = planParts(job.size, job.partSize ?? UPLOAD.partSizeBytes);
  const parallel = job.parallel ?? UPLOAD.parallelParts;
  const maxRetries = job.maxRetries ?? UPLOAD.maxPartRetries;
  const done = new Set([...(job.done ?? [])].filter((n) => n >= 1 && n <= plan.count));
  const queue = Array.from({ length: plan.count }, (_, i) => i + 1).filter((n) => !done.has(n));

  // One controller for the whole upload: a fatal error in one part stops the others.
  const inner = new AbortController();
  const onOuterAbort = () => inner.abort();
  job.signal?.addEventListener("abort", onOuterAbort);
  if (job.signal?.aborted) inner.abort();
  const signal = inner.signal;
  const throwIfCancelled = () => {
    if (signal.aborted) throw new UploadCancelled();
  };

  // ── Progress ──
  let doneBytes = [...done].reduce((t, n) => t + plan.sizeOf(n), 0);
  const inflight = new Map<number, number>();
  let reported = -1;
  const report = () => {
    let total = doneBytes;
    for (const b of inflight.values()) total += b;
    total = Math.min(job.size, total);
    if (total > reported) {
      reported = total;
      job.onProgress?.(total);
    }
  };
  report();

  // ── Pause while offline ──
  let pausedWorkers = 0;
  async function waitUntilOnline() {
    if (pausedWorkers++ === 0) job.onPause?.(true);
    try {
      while (!deps.isOnline()) {
        throwIfCancelled();
        await deps.waitForOnline(signal);
      }
      throwIfCancelled();
    } finally {
      if (--pausedWorkers === 0) job.onPause?.(false);
    }
  }

  // ── Signed URLs: lazily, in batches, cached while fresh ──
  const urls = new Map<number, { url: string; at: number }>();
  const signing = new Map<number, Promise<void>>();
  async function urlFor(n: number): Promise<string> {
    const cached = urls.get(n);
    if (cached && deps.now() - cached.at < URL_FRESH_MS) return cached.url;
    if (!signing.has(n)) {
      // Sign this part plus the next few queued parts that have no fresh URL yet.
      const batch = [n];
      for (const m of queue) {
        if (batch.length >= UPLOAD.signBatch) break;
        const c = urls.get(m);
        if (m !== n && !signing.has(m) && !(c && deps.now() - c.at < URL_FRESH_MS)) batch.push(m);
      }
      const p = deps.signParts(batch).then((signed) => {
        const at = deps.now();
        for (const s of signed) urls.set(s.partNumber, { url: s.url, at });
      });
      const settle = p.finally(() => batch.forEach((m) => signing.delete(m)));
      for (const m of batch) signing.set(m, settle);
    }
    await signing.get(n);
    const fresh = urls.get(n);
    if (!fresh) throw new PutError("fatal", `Part ${n} could not be signed.`);
    return fresh.url;
  }

  async function uploadPart(n: number) {
    let failures = 0;
    for (;;) {
      throwIfCancelled();
      if (!deps.isOnline()) {
        await waitUntilOnline();
        continue;
      }
      try {
        let url: string;
        try {
          url = await urlFor(n);
        } catch (e) {
          const status = httpStatus(e);
          // Our API said no (e.g. the upload expired): retrying won't help.
          if (status !== undefined && status >= 400 && status < 500) throw new PutError("fatal", (e as Error).message);
          throw e instanceof PutError ? e : new PutError("network", (e as Error).message);
        }
        inflight.set(n, 0);
        await deps.putPart(url, n, (loaded) => {
          inflight.set(n, Math.min(loaded, plan.sizeOf(n)));
          report();
        }, signal);
        inflight.delete(n);
        doneBytes += plan.sizeOf(n);
        done.add(n);
        report();
        job.onPartDone?.(n);
        return;
      } catch (e) {
        inflight.delete(n);
        throwIfCancelled();
        const err = e instanceof PutError ? e : new PutError("network", (e as Error).message ?? "Upload failed");
        if (err.kind === "fatal") throw err;
        if (err.kind === "expired") urls.delete(n);
        if (err.kind === "network" && !deps.isOnline()) {
          await waitUntilOnline(); // a dropped connection doesn't use up retries
          continue;
        }
        failures++;
        if (failures >= maxRetries) throw err;
        await deps.sleep(backoffMs(failures, deps.random), signal);
      }
    }
  }

  async function worker() {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) await uploadPart(n);
  }

  try {
    await Promise.all(Array.from({ length: Math.min(parallel, Math.max(queue.length, 1)) }, worker));
  } catch (e) {
    inner.abort(); // stop the other parts
    if (job.signal?.aborted) throw new UploadCancelled();
    throw e;
  } finally {
    job.signal?.removeEventListener("abort", onOuterAbort);
  }
}
