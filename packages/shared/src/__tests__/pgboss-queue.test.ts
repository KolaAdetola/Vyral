import { describe, expect, it, vi } from "vitest";
import { VIDEO_LIMITS } from "../limits";
import { PUBLISH_JOB_OPTIONS, QUEUES } from "../queue";
import { spikePublishSchema, spikeUploadSchema } from "../schemas";
import { MOCK_QUEUE_PREFIX, PgBossQueue, queueNameFor, toPgBossOptions } from "../server/pgboss-queue";

describe("toPgBossOptions", () => {
  it("maps the publish policy and the idempotency key", () => {
    expect(toPgBossOptions({ ...PUBLISH_JOB_OPTIONS, singletonKey: "idem_1" })).toEqual({
      singletonKey: "idem_1",
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
    });
  });

  it("leaves unset options out", () => {
    expect(toPgBossOptions()).toEqual({});
  });
});

describe("PgBossQueue", () => {
  it("refuses the transaction pooler", () => {
    expect(() => new PgBossQueue("postgresql://u:p@host:6543/postgres?pgbouncer=true")).toThrow(
      /DIRECT_URL/,
    );
  });
});

describe("mock mode uses its own queues", () => {
  const REAL = { PLATFORM_DRIVER: "real", STORAGE_DRIVER: "r2" };
  const MOCK = { PLATFORM_DRIVER: "mock", STORAGE_DRIVER: "local" };

  it("keeps the real queue names when both drivers are real (and by default)", () => {
    for (const name of Object.values(QUEUES)) {
      expect(queueNameFor(name, REAL)).toBe(name);
      expect(queueNameFor(name, {})).toBe(name);
    }
  });

  it("prefixes every queue when either driver is a mock", () => {
    for (const env of [MOCK, { PLATFORM_DRIVER: "mock", STORAGE_DRIVER: "r2" }, { PLATFORM_DRIVER: "real", STORAGE_DRIVER: "local" }]) {
      for (const name of Object.values(QUEUES)) expect(queueNameFor(name, env)).toBe(`${MOCK_QUEUE_PREFIX}${name}`);
    }
  });

  it("gives pg-boss valid queue names", () => {
    for (const name of Object.values(QUEUES)) expect(queueNameFor(name, MOCK)).toMatch(/^[\w.\-/]+$/);
  });

  /** A queue whose pg-boss calls are recorded instead of sent to a database. */
  function recorded(env: Record<string, string>) {
    const q = new PgBossQueue("postgresql://u:p@localhost:5432/postgres", env);
    const boss = (q as unknown as { boss: Record<string, (...a: unknown[]) => unknown> }).boss;
    const calls = { created: [] as string[], sent: [] as string[], worked: [] as string[] };
    vi.spyOn(boss, "start").mockResolvedValue(undefined as never);
    vi.spyOn(boss, "createQueue").mockImplementation(async (name: unknown) => void calls.created.push(String(name)));
    vi.spyOn(boss, "send").mockImplementation(async (name: unknown) => (calls.sent.push(String(name)), "job_1"));
    vi.spyOn(boss, "work").mockImplementation(async (name: unknown) => (calls.worked.push(String(name)), "w_1"));
    return { q, calls };
  }

  it("a mock worker never listens on, and a mock app never sends to, a real queue", async () => {
    const { q, calls } = recorded(MOCK);
    await q.enqueue(QUEUES.publish, { postTargetId: "t", workspaceId: "w" });
    await q.work(QUEUES.publish, async () => {});
    await q.work(QUEUES.metrics, async () => {});
    expect(calls.created).toEqual(Object.values(QUEUES).map((n) => `mock.${n}`));
    expect(calls.sent).toEqual(["mock.publish-target"]);
    expect(calls.worked).toEqual(["mock.publish-target", "mock.fetch-metrics"]);
  });

  it("the real worker and app use the real queues", async () => {
    const { q, calls } = recorded(REAL);
    await q.enqueue(QUEUES.publish, { postTargetId: "t", workspaceId: "w" });
    await q.work(QUEUES.publish, async () => {});
    expect(calls.created).toEqual(Object.values(QUEUES));
    expect(calls.sent).toEqual(["publish-target"]);
    expect(calls.worked).toEqual(["publish-target"]);
  });
});

describe("spike schemas", () => {
  const upload = {
    workspaceId: "ws",
    fileName: "clip.mp4",
    mimeType: "video/mp4",
    sizeBytes: 1_000_000,
    durationSec: 30,
  };
  it("rejects videos over 60s or the size cap, and other types", () => {
    expect(spikeUploadSchema.safeParse(upload).success).toBe(true);
    expect(spikeUploadSchema.safeParse({ ...upload, durationSec: 61 }).success).toBe(false);
    expect(
      spikeUploadSchema.safeParse({ ...upload, sizeBytes: VIDEO_LIMITS.maxSizeBytes + 1 }).success,
    ).toBe(false);
    expect(spikeUploadSchema.safeParse({ ...upload, mimeType: "video/webm" }).success).toBe(false);
  });
  it("requires a title", () => {
    const ok = { workspaceId: "ws", videoId: "v", socialAccountId: "a", uploadId: "u", etag: "\"e\"", title: "Hi", madeForKids: false };
    expect(spikePublishSchema.safeParse(ok).success).toBe(true);
    expect(spikePublishSchema.safeParse({ ...ok, title: "  " }).success).toBe(false);
    // YouTube's made-for-kids answer is required: no default.
    const { madeForKids: _omit, ...unanswered } = ok;
    expect(spikePublishSchema.safeParse(unanswered).success).toBe(false);
  });
});
