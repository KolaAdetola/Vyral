import { describe, expect, it, vi } from "vitest";
import type { PlatformErrorType, PublishInput } from "@vywal/shared";
import { createAdapters } from "../adapters";
import { SLOW_TAG_MS, createMockAdapter, parseFailTag } from "../adapters/mock";
import { createTikTokMockAdapter } from "../adapters/tiktok.mock";
import { handlePublish } from "../jobs/publish";
import type { PublishStore, PublishTargetRecord } from "../jobs/publish-store";

function input(caption: string, idempotencyKey = "idem_1"): PublishInput {
  return {
    target: { postTargetId: "t1", idempotencyKey, title: "Title", caption },
    video: { signedUrl: "http://never-read", mimeType: "video/mp4", sizeBytes: 1000, durationSec: 10 },
    account: { socialAccountId: "a1", externalAccountId: "UC1", accessToken: "mock_access" },
  };
}

const noSleep = { sleep: vi.fn(async () => {}) };

describe("mock adapter failure tags", () => {
  it.each([
    ["[fail:auth]", "AUTH_EXPIRED"],
    ["[fail:media]", "INVALID_MEDIA"],
    ["[fail:rate]", "RATE_LIMITED"],
    ["[fail:down]", "PLATFORM_DOWN"],
  ] as [string, PlatformErrorType][])("%s throws %s", async (tag, type) => {
    const adapter = createMockAdapter("YOUTUBE", noSleep);
    await expect(adapter.publish(input(`hello ${tag}`))).rejects.toMatchObject({
      name: "PlatformError",
      type,
    });
  });

  it("permanent tags fail every attempt; transient tags fail once by default", async () => {
    const adapter = createMockAdapter("TIKTOK", noSleep);
    await expect(adapter.publish(input("[fail:media]", "k_media"))).rejects.toThrow();
    await expect(adapter.publish(input("[fail:media]", "k_media"))).rejects.toThrow();
    await expect(adapter.publish(input("[fail:down]", "k_down"))).rejects.toThrow();
    await expect(adapter.publish(input("[fail:down]", "k_down"))).resolves.toMatchObject({
      externalPostId: "mock_k_down",
    });
  });

  it("[fail:rate:N] fails the first N attempts", async () => {
    const adapter = createMockAdapter("YOUTUBE", noSleep);
    await expect(adapter.publish(input("[fail:rate:2]"))).rejects.toThrow();
    await expect(adapter.publish(input("[fail:rate:2]"))).rejects.toThrow();
    await expect(adapter.publish(input("[fail:rate:2]"))).resolves.toBeTruthy();
    expect(parseFailTag("[fail:rate:6]")).toEqual({ type: "RATE_LIMITED", times: 6 });
    expect(parseFailTag("no tags")).toBeNull();
  });

  it("[slow] waits 5 seconds", async () => {
    const sleep = vi.fn(async () => {});
    await createMockAdapter("YOUTUBE", { sleep }).publish(input("[slow] hi"));
    expect(sleep).toHaveBeenCalledWith(SLOW_TAG_MS);
  });

  it("publishes as mock_<idempotencyKey> without reading the video", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await createMockAdapter("YOUTUBE", noSleep).publish(input("plain", "abc"));
    expect(result.externalPostId).toBe("mock_abc");
    expect(result.externalPostUrl).toContain("mock_abc");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("mock adapter data", () => {
  it("metrics grow on every call", async () => {
    let t = Date.UTC(2026, 11, 11);
    const adapter = createMockAdapter("TIKTOK", { now: () => t });
    const account = input("").account;
    const first = await adapter.fetchMetrics(account, "mock_x");
    t += 60_000;
    const second = await adapter.fetchMetrics(account, "mock_x");
    expect(second!.views).toBeGreaterThan(first!.views);
    expect(second!.likes).toBeGreaterThanOrEqual(first!.likes);
  });

  it("refreshToken returns a fake token valid for an hour", async () => {
    const t = Date.UTC(2026, 11, 11);
    const next = await createMockAdapter("YOUTUBE", { now: () => t }).refreshToken(input("").account);
    expect(next.accessToken).toMatch(/^mock_access_/);
    expect(new Date(next.expiresAt).getTime()).toBe(t + 3600_000);
  });

  it("TikTok creator info offers the privacy levels, and validation enforces the sharing rules", async () => {
    const tiktok = createTikTokMockAdapter(noSleep);
    const info = await tiktok.getCreatorInfo!(input("").account);
    expect(info.privacyLevelOptions).toContain("SELF_ONLY");
    expect(info.canPostNow).toBe(true);

    const video = input("").video;
    const base = { postTargetId: "t", idempotencyKey: "k", caption: "hi" };
    // No privacy chosen and no consent: both must be flagged.
    const issues = tiktok.validate({ ...base, platformOptions: {} }, video);
    expect(issues.map((i) => i.field)).toEqual(["platformOptions", "platformOptions"]);
    expect(
      tiktok.validate(
        { ...base, platformOptions: { privacyLevel: "SELF_ONLY", userConsented: true } },
        video,
      ),
    ).toEqual([]);
    expect(createMockAdapter("YOUTUBE").getCreatorInfo).toBeUndefined();
  });

  it("YouTube validation matches the real adapter's rules", () => {
    const issues = createMockAdapter("YOUTUBE").validate(
      { postTargetId: "t", idempotencyKey: "k", caption: "x" },
      input("").video,
    );
    expect(issues[0]).toMatchObject({ field: "title" });
  });
});

describe("createAdapters", () => {
  it("registers mock YouTube and TikTok when PLATFORM_DRIVER=mock", () => {
    const registry = createAdapters({ PLATFORM_DRIVER: "mock" });
    expect(Object.keys(registry).sort()).toEqual(["TIKTOK", "YOUTUBE"]);
  });

  it("refuses the mock in production", () => {
    expect(() => createAdapters({ PLATFORM_DRIVER: "mock", NODE_ENV: "production" })).toThrow(/production/);
  });

  it("real driver registers each platform whose credentials are set", () => {
    expect(() => createAdapters({})).toThrow(/No platform is configured/);
    expect(
      Object.keys(createAdapters({ YOUTUBE_CLIENT_ID: "id", YOUTUBE_CLIENT_SECRET: "s" })),
    ).toEqual(["YOUTUBE"]);
    const tiktokEnv = { TIKTOK_CLIENT_KEY: "k", TIKTOK_CLIENT_SECRET: "s", TIKTOK_REDIRECT_URI: "https://x/cb" };
    expect(Object.keys(createAdapters(tiktokEnv))).toEqual(["TIKTOK"]);
    const logged: string[] = [];
    createAdapters(tiktokEnv, undefined, (m) => logged.push(m));
    expect(logged.join()).toMatch(/YouTube not configured/);
  });
});

describe("mock adapter through handlePublish", () => {
  /** A stateful in-memory store, so a second run sees what the first one wrote. */
  function statefulStore(record: PublishTargetRecord) {
    const store: PublishStore = {
      loadTarget: async (id) => (id === record.id ? { ...record } : null),
      planCheck: async () => ({ plan: "FREE", paidWithCredit: false, postsUsedBefore: 0 }),
      markPosting: async () => {
        record.status = "POSTING";
        record.attempts += 1;
      },
      setProgress: async (_id, _stage, externalPostId) => {
        if (externalPostId) record.externalPostId = externalPostId;
      },
      markPublished: async (_id, externalPostId) => {
        record.status = "PUBLISHED";
        record.externalPostId = externalPostId;
      },
      markError: async (_id, status) => {
        record.status = status;
      },
      saveTokens: async () => {},
      markAccountExpired: async () => {},
    };
    return store;
  }

  it("a retryable failure goes back to QUEUED, then PUBLISHED on the retry", async () => {
    const record: PublishTargetRecord = {
      id: "target_1",
      status: "QUEUED",
      attempts: 0,
      idempotencyKey: "idem_rate",
      externalPostId: null,
      title: "Title",
      caption: "Testing retries [fail:rate]",
      platformOptions: undefined,
      video: { r2Key: "ws/A/videos/v.mp4", mimeType: "video/mp4", sizeBytes: 1000, durationSec: 10 },
      account: {
        id: "acct_1",
        platform: "YOUTUBE",
        status: "ACTIVE",
        externalAccountId: "UC1",
        encryptedAccessToken: "enc(mock_access)",
        encryptedRefreshToken: "enc(mock_refresh)",
        tokenExpiresAt: null,
      },
    };
    const run = handlePublish({
      storeFor: () => statefulStore(record),
      adapters: createAdapters({ PLATFORM_DRIVER: "mock" }, noSleep),
      signVideoUrl: async (key) => `http://localhost:3000/api/dev-storage/objects/${key}`,
      encrypt: (p) => `enc(${p})`,
      decrypt: (s) => s.slice(4, -1),
      log: { info: () => {}, warn: () => {} },
    });
    const job = { id: "job_1", data: { postTargetId: "target_1", workspaceId: "A" } };

    await expect(run(job)).rejects.toThrow(/RATE_LIMITED/);
    expect(record.status).toBe("QUEUED");

    await run(job); // pg-boss retries the same job
    expect(record.status).toBe("PUBLISHED");
    expect(record.externalPostId).toBe("mock_idem_rate");
    expect(record.attempts).toBe(2);
  });
});
