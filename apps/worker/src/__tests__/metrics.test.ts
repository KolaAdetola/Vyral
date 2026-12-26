import { describe, expect, it, vi } from "vitest";
import { METRICS_SCHEDULE_MS, PlatformError, type Metrics, type PlatformAdapter } from "@vywal/shared";
import { handleMetrics, type MetricsDeps } from "../jobs/metrics";
import type { MetricsStore, MetricsTargetRecord } from "../jobs/metrics-store";
import { handlePublish } from "../jobs/publish";
import { TikTokAdapter, isPublishId } from "../adapters/tiktok";
import { createMockTikTokApi } from "@vywal/shared/server";

const NOW = new Date("2026-12-15T12:00:00Z");
const PUBLISHED = new Date(NOW.getTime() - 2 * 3600_000);
const STATS: Metrics = { views: 120, likes: 9, comments: 2, shares: 0 };

function record(over: Partial<MetricsTargetRecord> = {}): MetricsTargetRecord {
  return {
    id: "t1",
    status: "PUBLISHED",
    externalPostId: "vid1",
    publishedAt: PUBLISHED,
    archived: false,
    removedOnPlatformAt: null,
    account: {
      id: "acc1",
      platform: "YOUTUBE",
      status: "ACTIVE",
      externalAccountId: "UC1",
      encryptedAccessToken: "enc(ACCESS)",
      encryptedRefreshToken: "enc(REFRESH)",
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    },
    ...over,
  };
}

function setup(
  targets: Record<string, MetricsTargetRecord[]>,
  fetchMetrics: PlatformAdapter["fetchMetrics"] = async () => STATS,
  platform: "YOUTUBE" | "TIKTOK" = "YOUTUBE",
) {
  const stores: Record<string, MetricsStore & Record<string, ReturnType<typeof vi.fn>>> = {};
  const storeFor = (ws: string) =>
    (stores[ws] ??= {
      loadTarget: vi.fn(async (id: string) => targets[ws]?.find((t) => t.id === id) ?? null),
      insertMetric: vi.fn(async () => {}),
      markChecked: vi.fn(async () => {}),
      saveTokens: vi.fn(async () => {}),
      markAccountExpired: vi.fn(async () => {}),
    });
  const adapter = {
    platform,
    publish: vi.fn(),
    fetchMetrics: vi.fn(fetchMetrics),
    refreshToken: vi.fn(async () => ({ accessToken: "NEW", expiresAt: "2026-12-15T13:00:00Z" })),
    validate: vi.fn(() => []),
  };
  const enqueue = vi.fn(async () => "job");
  const deps: MetricsDeps = {
    storeFor,
    adapters: { [platform]: adapter },
    enqueue,
    encrypt: (p) => `enc(${p})`,
    decrypt: (s) => s.replace(/^enc\((.*)\)$/, "$1"),
    log: { info: () => {}, warn: () => {} },
    now: () => NOW,
  };
  return { run: handleMetrics(deps), stores, adapter, enqueue };
}

const job = (ws: string, step?: number, postTargetId = "t1") => ({ id: "j", data: { workspaceId: ws, postTargetId, step } });

describe("metrics job", () => {
  it("saves a new snapshot and queues the next one on the schedule", async () => {
    const { run, stores, enqueue, adapter } = setup({ A: [record()] });
    await run(job("A", 0));
    expect(adapter.fetchMetrics.mock.calls[0]![0].accessToken).toBe("ACCESS");
    expect(stores.A!.insertMetric).toHaveBeenCalledWith("t1", STATS, NOW);
    expect(enqueue).toHaveBeenCalledWith(
      { postTargetId: "t1", workspaceId: "A", step: 1 },
      expect.objectContaining({
        singletonKey: "metrics:t1:1",
        startAfter: new Date(PUBLISHED.getTime() + METRICS_SCHEDULE_MS[1]!),
        retryLimit: 2,
      }),
    );
  });

  it("the last snapshot and a one-off refresh queue nothing", async () => {
    const { run, enqueue, stores } = setup({ A: [record()] });
    await run(job("A", METRICS_SCHEDULE_MS.length - 1));
    await run(job("A"));
    expect(enqueue).not.toHaveBeenCalled();
    expect(stores.A!.insertMetric).toHaveBeenCalledTimes(2);
  });

  it("a late job never schedules the next one in the past", async () => {
    const old = record({ publishedAt: new Date(NOW.getTime() - 40 * 86400_000) });
    const { run, enqueue } = setup({ A: [old] });
    await run(job("A", 2));
    const opts = (enqueue.mock.calls[0] as unknown as [unknown, { startAfter: Date }])[1];
    expect(opts.startAfter.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("workspace isolation: a job naming workspace B can't read or write A's target", async () => {
    const { run, stores, adapter, enqueue } = setup({ A: [record()] });
    await run(job("B", 0));
    expect(stores.B!.loadTarget).toHaveBeenCalledWith("t1");
    expect(stores.A).toBeUndefined();
    expect(adapter.fetchMetrics).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does nothing for a target that isn't published", async () => {
    const { run, adapter, enqueue } = setup({ A: [record({ status: "FAILED", externalPostId: null })] });
    await run(job("A", 0));
    expect(adapter.fetchMetrics).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("no stats on the platform: saves nothing, keeps the schedule", async () => {
    const { run, stores, enqueue } = setup({ A: [record()] }, async () => null);
    await run(job("A", 0));
    expect(stores.A!.insertMetric).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("skips an account that needs reconnecting, but keeps the schedule", async () => {
    const t = record();
    t.account.status = "EXPIRED";
    const { run, adapter, enqueue } = setup({ A: [t] });
    await run(job("A", 0));
    expect(adapter.fetchMetrics).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("refreshes a revoked token once and stores the new one", async () => {
    let calls = 0;
    const { run, stores, adapter } = setup({ A: [record()] }, async () => {
      if (calls++ === 0) throw new PlatformError("AUTH_EXPIRED", "expired");
      return STATS;
    });
    await run(job("A", 0));
    expect(adapter.refreshToken).toHaveBeenCalledOnce();
    expect(stores.A!.saveTokens).toHaveBeenCalledWith("acc1", expect.objectContaining({ encryptedAccessToken: "enc(NEW)" }));
    expect(stores.A!.insertMetric).toHaveBeenCalledOnce();
  });

  it("a refused refresh marks the account for reconnecting and doesn't retry", async () => {
    const { run, stores, adapter } = setup({ A: [record()] }, async () => {
      throw new PlatformError("AUTH_EXPIRED", "expired");
    });
    adapter.refreshToken.mockRejectedValueOnce(new PlatformError("AUTH_EXPIRED", "refused"));
    await expect(run(job("A", 0))).resolves.toBeUndefined();
    expect(stores.A!.markAccountExpired).toHaveBeenCalledWith("acc1");
  });

  it("rethrows a transient error so the queue retries, after the next snapshot is queued", async () => {
    const { run, enqueue, stores } = setup({ A: [record()] }, async () => {
      throw new PlatformError("PLATFORM_DOWN", "down");
    });
    await expect(run(job("A", 0))).rejects.toThrow("PLATFORM_DOWN");
    expect(enqueue).toHaveBeenCalledOnce();
    expect(stores.A!.insertMetric).not.toHaveBeenCalled();
  });
});

describe("removed on the platform", () => {
  const tiktok = (over: Partial<MetricsTargetRecord> = {}) => {
    const r = record({ externalPostId: "7300000000000000000", ...over });
    r.account = { ...r.account, platform: "TIKTOK" };
    return r;
  };

  it("YouTube answering without the video marks it removed, and the check is recorded", async () => {
    const { run, stores } = setup({ A: [record()] }, async () => null);
    await run(job("A"));
    expect(stores.A!.markChecked).toHaveBeenCalledWith("t1", NOW, NOW);
    expect(stores.A!.insertMetric).not.toHaveBeenCalled();
  });

  it("keeps the first time it was seen gone", async () => {
    const first = new Date(NOW.getTime() - 86400_000);
    const { run, stores } = setup({ A: [record({ removedOnPlatformAt: first })] }, async () => null);
    await run(job("A"));
    expect(stores.A!.markChecked).toHaveBeenCalledWith("t1", NOW, first);
  });

  it("numbers coming back clear the mark", async () => {
    const { run, stores } = setup({ A: [record({ removedOnPlatformAt: new Date(NOW.getTime() - 3600_000) })] });
    await run(job("A"));
    expect(stores.A!.insertMetric).toHaveBeenCalledWith("t1", STATS, NOW);
    expect(stores.A!.markChecked).toHaveBeenCalledWith("t1", NOW, null);
  });

  it.each([
    ["network", new PlatformError("PLATFORM_DOWN", "down")],
    ["quota", new PlatformError("RATE_LIMITED", "quota")],
    ["auth", new PlatformError("AUTH_EXPIRED", "expired")],
    ["unknown", new PlatformError("UNKNOWN", "odd")],
  ])("a %s error never marks the video removed, or even checked", async (_name, error) => {
    const { run, stores, adapter } = setup({ A: [record()] }, async () => {
      throw error;
    });
    adapter.refreshToken.mockRejectedValue(new PlatformError("AUTH_EXPIRED", "refused"));
    await run(job("A")).catch(() => {});
    expect(stores.A!.markChecked).not.toHaveBeenCalled();
    expect(stores.A!.insertMetric).not.toHaveBeenCalled();
  });

  it("TikTok without numbers (private, or unknown) is never marked removed", async () => {
    const { run, stores } = setup({ A: [tiktok()] }, async () => null, "TIKTOK");
    await run(job("A"));
    expect(stores.A!.markChecked).toHaveBeenCalledWith("t1", NOW, undefined);
  });

  it("a post removed from Vywal isn't measured or scheduled any more", async () => {
    const { run, stores, adapter, enqueue } = setup({ A: [record({ archived: true })] });
    await run(job("A", 0));
    expect(adapter.fetchMetrics).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(stores.A!.markChecked).not.toHaveBeenCalled();
  });
});

describe("publish queues the first snapshot", () => {
  it("an hour after the post goes live", async () => {
    const enqueueMetrics = vi.fn(async () => "job");
    const run = handlePublish({
      storeFor: () => ({
        loadTarget: async () => ({
          id: "t1",
          status: "QUEUED",
          attempts: 0,
          idempotencyKey: "k",
          externalPostId: null,
          title: "T",
          caption: "C",
          platformOptions: undefined,
          video: { r2Key: "k", mimeType: "video/mp4", sizeBytes: 1, durationSec: 1 },
          account: { ...record().account },
        }),
        planCheck: async () => null,
        markPosting: async () => {},
        setProgress: async () => {},
        markPublished: async () => {},
        markError: async () => {},
        saveTokens: async () => {},
        markAccountExpired: async () => {},
      }),
      adapters: {
        YOUTUBE: {
          platform: "YOUTUBE",
          publish: async () => ({ externalPostId: "vid1" }),
          fetchMetrics: async () => null,
          refreshToken: async () => ({ accessToken: "x", expiresAt: NOW.toISOString() }),
          validate: () => [],
        },
      },
      signVideoUrl: async () => "https://r2/x",
      encrypt: (p) => p,
      decrypt: (s) => s,
      log: { info: () => {}, warn: () => {} },
      now: () => NOW,
      enqueueMetrics,
    });
    await run({ id: "j", data: { postTargetId: "t1", workspaceId: "A" } });
    expect(enqueueMetrics).toHaveBeenCalledWith(
      { postTargetId: "t1", workspaceId: "A", step: 0 },
      expect.objectContaining({ singletonKey: "metrics:t1:0", startAfter: new Date(NOW.getTime() + 3600_000) }),
    );
  });
});

describe("TikTok stats", () => {
  const account = { socialAccountId: "a", externalAccountId: "open", accessToken: "tok" };

  it("a private post (stored under its publish id) has no stats, and TikTok isn't asked", async () => {
    const api = createMockTikTokApi();
    const spy = vi.spyOn(api, "queryVideos");
    const adapter = new TikTokAdapter({ api });
    expect(isPublishId("v_pub_file~v2.123")).toBe(true);
    expect(await adapter.fetchMetrics(account, "v_pub_file~v2.123")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("a public post returns its counts; one TikTok doesn't know returns null", async () => {
    const adapter = new TikTokAdapter({ api: createMockTikTokApi() });
    expect(await adapter.fetchMetrics(account, "mock_post_1")).toMatchObject({ views: 40 });
    expect(await adapter.fetchMetrics(account, "7300000000000000000")).toBeNull();
  });
});
