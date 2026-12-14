import { describe, expect, it } from "vitest";
import { backoffMs, PutError, runUpload, UploadCancelled, URL_FRESH_MS, type EngineDeps } from "../upload-engine";

const PART = 100;

type Behaviour = (attempt: number, url: string) => PutError | Error | null | "hang";

/** Fake browser: records signing, concurrency and sleeps; each part can be scripted to fail. */
function harness(opts: { behaviour?: Record<number, Behaviour>; delayMs?: number } = {}) {
  const signed: number[][] = [];
  const puts: number[] = [];
  const attempts = new Map<number, number>();
  const sleeps: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let online = true;
  let clock = 0;
  let wakers: (() => void)[] = [];
  let signVersion = 0;

  const deps: EngineDeps = {
    async signParts(ns) {
      signed.push([...ns]);
      signVersion++;
      return ns.map((n) => ({ partNumber: n, url: `u${n}v${signVersion}` }));
    },
    async putPart(url, n, onBytes, signal) {
      const attempt = (attempts.get(n) ?? 0) + 1;
      attempts.set(n, attempt);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((r) => setTimeout(r, opts.delayMs ?? 1));
        if (signal.aborted) throw new UploadCancelled();
        const outcome = opts.behaviour?.[n]?.(attempt, url) ?? null;
        if (outcome === "hang") {
          await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new UploadCancelled())));
        }
        if (outcome instanceof Error) throw outcome;
        onBytes(PART / 2);
        onBytes(PART);
        puts.push(n);
      } finally {
        inFlight--;
      }
    },
    isOnline: () => online,
    waitForOnline: (signal) =>
      new Promise<void>((resolve, reject) => {
        wakers.push(resolve);
        signal.addEventListener("abort", () => reject(new UploadCancelled()));
      }),
    async sleep(ms) {
      sleeps.push(ms);
    },
    now: () => clock,
    random: () => 0.5,
  };
  return {
    deps,
    signed,
    puts,
    attempts,
    sleeps,
    get maxInFlight() {
      return maxInFlight;
    },
    setOnline(v: boolean) {
      online = v;
      if (v) {
        const w = wakers;
        wakers = [];
        w.forEach((f) => f());
      }
    },
    advance(ms: number) {
      clock += ms;
    },
  };
}

describe("runUpload", () => {
  it("uploads every part, never more than 3 at once, signing in small batches", async () => {
    const h = harness({ delayMs: 5 });
    await runUpload({ size: 10 * PART + 7, partSize: PART }, h.deps);
    expect([...h.puts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(h.maxInFlight).toBeLessThanOrEqual(3);
    expect(h.maxInFlight).toBe(3);
    for (const batch of h.signed) expect(batch.length).toBeLessThanOrEqual(6);
    expect(h.signed.flat().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); // each signed once
  });

  it("skips parts already stored when resuming", async () => {
    const h = harness();
    const progress: number[] = [];
    await runUpload({ size: 4 * PART, partSize: PART, done: [1, 2], onProgress: (b) => progress.push(b) }, h.deps);
    expect([...h.puts].sort()).toEqual([3, 4]);
    expect(h.signed.flat()).not.toContain(1);
    expect(progress[0]).toBe(2 * PART); // starts from what was already stored
    expect(progress.at(-1)).toBe(4 * PART);
  });

  it("reports progress that only goes up and ends at the file size", async () => {
    const h = harness({ behaviour: { 2: (a) => (a === 1 ? new PutError("retryable", "busy") : null) } });
    const progress: number[] = [];
    await runUpload({ size: 3 * PART + 1, partSize: PART, onProgress: (b) => progress.push(b) }, h.deps);
    for (let i = 1; i < progress.length; i++) expect(progress[i]).toBeGreaterThan(progress[i - 1]!);
    expect(progress.at(-1)).toBe(3 * PART + 1);
  });

  it("retries a flaky part with growing backoff and then succeeds", async () => {
    const h = harness({ behaviour: { 2: (a) => (a <= 3 ? new PutError("retryable", "busy") : null) } });
    await runUpload({ size: 3 * PART, partSize: PART }, h.deps);
    expect(h.attempts.get(2)).toBe(4);
    expect(h.sleeps).toEqual([1000, 2000, 4000]);
  });

  it("gives up on a part after 5 failures and stops the others", async () => {
    const h = harness({ behaviour: { 1: () => new PutError("retryable", "still busy"), 3: () => "hang" } });
    await expect(runUpload({ size: 3 * PART, partSize: PART }, h.deps)).rejects.toThrow("still busy");
    expect(h.attempts.get(1)).toBe(5);
  });

  it("a fatal error stops at once", async () => {
    const h = harness({ behaviour: { 2: () => new PutError("fatal", "Storage refused the upload (HTTP 400).") } });
    await expect(runUpload({ size: 2 * PART, partSize: PART }, h.deps)).rejects.toMatchObject({ kind: "fatal" });
    expect(h.attempts.get(2)).toBe(1);
  });

  it("an expired link is signed again", async () => {
    const h = harness({ behaviour: { 1: (_a, url) => (url.endsWith("v1") ? new PutError("expired", "expired") : null) } });
    await runUpload({ size: PART, partSize: PART }, h.deps);
    expect(h.signed).toEqual([[1], [1]]);
    expect(h.puts).toEqual([1]);
  });

  it("re-signs URLs that have gone stale before using them", async () => {
    const h = harness();
    let first = true;
    const deps: EngineDeps = {
      ...h.deps,
      putPart: async (url, n, onBytes, signal) => {
        if (first) {
          first = false;
          h.advance(URL_FRESH_MS + 1); // the first part took 10+ minutes
        }
        return h.deps.putPart(url, n, onBytes, signal);
      },
    };
    await runUpload({ size: 2 * PART, partSize: PART, parallel: 1 }, deps);
    expect(h.signed).toEqual([[1, 2], [2]]);
  });

  it("pauses while offline without using up retries, then carries on", async () => {
    const pauses: boolean[] = [];
    const h = harness({
      behaviour: {
        2: (a) => {
          if (a === 1) {
            h.setOnline(false);
            setTimeout(() => h.setOnline(true), 20);
            return new PutError("network", "dropped");
          }
          return null;
        },
      },
    });
    await runUpload({ size: 3 * PART, partSize: PART, onPause: (p) => pauses.push(p) }, h.deps);
    expect(pauses).toEqual([true, false]);
    expect(h.sleeps).toEqual([]); // no backoff: going offline isn't a failure
    expect([...h.puts].sort()).toEqual([1, 2, 3]);
  });

  it("a failed signing request that our API refused (4xx) is final", async () => {
    const h = harness();
    const deps: EngineDeps = {
      ...h.deps,
      signParts: async () => Promise.reject(Object.assign(new Error("This upload expired. Start it again."), { status: 410 })),
    };
    await expect(runUpload({ size: PART, partSize: PART }, deps)).rejects.toThrow("This upload expired");
  });

  it("cancelling stops every part", async () => {
    const h = harness({ behaviour: { 1: () => "hang", 2: () => "hang" } });
    const controller = new AbortController();
    const run = runUpload({ size: 2 * PART, partSize: PART, signal: controller.signal }, h.deps);
    setTimeout(() => controller.abort(), 10);
    await expect(run).rejects.toBeInstanceOf(UploadCancelled);
    expect(h.puts).toEqual([]);
  });
});

describe("backoffMs", () => {
  it("doubles from 1 s and caps at 30 s, with jitter", () => {
    expect([1, 2, 3, 4, 5].map((f) => backoffMs(f, () => 0.5))).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(backoffMs(10, () => 0.5)).toBe(30000);
    expect(backoffMs(1, () => 0)).toBe(750);
    expect(backoffMs(1, () => 1)).toBe(1250);
  });
});
