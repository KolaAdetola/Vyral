import { describe, expect, it, vi } from "vitest";
import { PlatformError, type PlatformAdapter } from "@vywal/shared";
import { mapTikTokError } from "@vywal/shared/server";
import { MAX_PUBLISH_ATTEMPTS, handlePublish, type PublishDeps } from "../jobs/publish";
import type { PublishStore, PublishTargetRecord } from "../jobs/publish-store";

const ACCESS = "ya29.ACCESS-SECRET";
const REFRESH = "1//REFRESH-SECRET";
const NEW_ACCESS = "ya29.NEW-ACCESS-SECRET";
const NOW = new Date("2026-12-11T12:00:00Z");

function record(overrides: Partial<PublishTargetRecord> = {}): PublishTargetRecord {
  return {
    id: "target_a",
    status: "QUEUED",
    attempts: 0,
    idempotencyKey: "idem_a",
    externalPostId: null,
    title: "Title",
    caption: "Caption",
    platformOptions: { privacyStatus: "private" },
    video: { r2Key: "ws/A/videos/v.mp4", mimeType: "video/mp4", sizeBytes: 1000, durationSec: 10 },
    account: {
      id: "acct_a",
      platform: "YOUTUBE",
      status: "ACTIVE",
      externalAccountId: "UC1",
      encryptedAccessToken: `enc(${ACCESS})`,
      encryptedRefreshToken: `enc(${REFRESH})`,
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    },
    ...overrides,
  };
}

/** In-memory store holding targets per workspace, mimicking workspaceDb scoping. */
type PlanAnswer = { plan: string; paidWithCredit: boolean; postsUsedBefore: number };

function fakeStores(targets: Record<string, PublishTargetRecord[]>, plan: PlanAnswer = { plan: "FREE", paidWithCredit: false, postsUsedBefore: 0 }) {
  const stores: Record<string, PublishStore & Record<string, ReturnType<typeof vi.fn>>> = {};
  const storeFor = (workspaceId: string) => {
    stores[workspaceId] ??= {
      loadTarget: vi.fn(async (id: string) => targets[workspaceId]?.find((t) => t.id === id) ?? null),
      planCheck: vi.fn(async () => plan),
      markPosting: vi.fn(async () => {}),
      setProgress: vi.fn(async () => {}),
      markPublished: vi.fn(async () => {}),
      markError: vi.fn(async () => {}),
      saveTokens: vi.fn(async () => {}),
      markAccountExpired: vi.fn(async () => {}),
    };
    return stores[workspaceId]!;
  };
  return { storeFor, stores };
}

function fakeAdapter(publish: PlatformAdapter["publish"]) {
  return {
    platform: "YOUTUBE" as const,
    publish: vi.fn(publish),
    refreshToken: vi.fn(async () => ({ accessToken: NEW_ACCESS, expiresAt: "2026-12-11T13:00:00Z" })),
    fetchMetrics: vi.fn(),
    validate: vi.fn(() => []),
  };
}

function setup(
  targets: Record<string, PublishTargetRecord[]>,
  adapter = fakeAdapter(async () => ({ externalPostId: "vid1", externalPostUrl: "https://youtu.be/vid1" })),
  billingEnabled = false,
  plan?: PlanAnswer,
  overrides: Partial<PublishDeps> = {},
) {
  const { storeFor, stores } = fakeStores(targets, plan);
  const logs: unknown[] = [];
  const deps: PublishDeps = {
    storeFor,
    adapters: { YOUTUBE: adapter },
    signVideoUrl: vi.fn(async (key: string) => `https://r2.example/${key}?sig`),
    encrypt: (p) => `enc(${p})`,
    decrypt: (s) => s.replace(/^enc\((.*)\)$/, "$1"),
    log: {
      info: (msg, f) => logs.push({ msg, ...f }),
      warn: (msg, f) => logs.push({ msg, ...f }),
    },
    now: () => NOW,
    reportError: vi.fn(),
    billingEnabled,
    ...overrides,
  };
  return { run: handlePublish(deps), stores, adapter, logs, reportError: deps.reportError as ReturnType<typeof vi.fn> };
}

const job = (workspaceId: string, postTargetId = "target_a") => ({ id: "job1", data: { workspaceId, postTargetId } });

describe("handlePublish", () => {
  it("publishes and stores the external id", async () => {
    const { run, stores, adapter } = setup({ A: [record()] });
    await run(job("A"));
    expect(stores.A!.markPosting).toHaveBeenCalledWith("target_a");
    expect(stores.A!.markPublished).toHaveBeenCalledWith("target_a", "vid1", "https://youtu.be/vid1");
    expect(adapter.publish.mock.calls[0]![0].account.accessToken).toBe(ACCESS);
  });

  it("a job naming workspace B cannot load or touch workspace A's target", async () => {
    const { run, stores, adapter } = setup({ A: [record()] });
    await run(job("B"));
    expect(stores.B!.loadTarget).toHaveBeenCalledWith("target_a");
    expect(stores.B!.markPosting).not.toHaveBeenCalled();
    expect(stores.A).toBeUndefined();
    expect(adapter.publish).not.toHaveBeenCalled();
  });

  it("skips a target that is already published (no double post)", async () => {
    const { run, stores, adapter } = setup({ A: [record({ status: "PUBLISHED", externalPostId: "vid0" })] });
    await run(job("A"));
    expect(adapter.publish).not.toHaveBeenCalled();
    expect(stores.A!.markPosting).not.toHaveBeenCalled();
  });

  it("requeues and rethrows a retryable error", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("RATE_LIMITED", "slow down");
    });
    const { run, stores } = setup({ A: [record()] }, adapter);
    await expect(run(job("A"))).rejects.toThrow(/RATE_LIMITED/);
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "QUEUED", "RATE_LIMITED", "slow down", null);
  });

  it("fails without rethrowing when retries are used up", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("PLATFORM_DOWN", "down");
    });
    const { run, stores } = setup({ A: [record({ attempts: MAX_PUBLISH_ATTEMPTS - 1 })] }, adapter);
    await expect(run(job("A"))).resolves.toBeUndefined();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "PLATFORM_DOWN", "down", null);
  });

  it("fails fast on invalid media", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("INVALID_MEDIA", "bad file");
    });
    const { run, stores } = setup({ A: [record()] }, adapter);
    await expect(run(job("A"))).resolves.toBeUndefined();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "INVALID_MEDIA", "bad file", null);
    expect(adapter.publish).toHaveBeenCalledTimes(1);
  });

  it("refreshes an expiring token first and stores it encrypted", async () => {
    const expiring = record();
    expiring.account.tokenExpiresAt = new Date(NOW.getTime() + 10_000);
    const { run, stores, adapter } = setup({ A: [expiring] });
    await run(job("A"));
    expect(adapter.refreshToken).toHaveBeenCalledTimes(1);
    expect(stores.A!.saveTokens).toHaveBeenCalledWith("acct_a", {
      encryptedAccessToken: `enc(${NEW_ACCESS})`,
      encryptedRefreshToken: undefined,
      tokenExpiresAt: new Date("2026-12-11T13:00:00Z"),
    });
    expect(adapter.publish.mock.calls[0]![0].account.accessToken).toBe(NEW_ACCESS);
  });

  it("on AUTH_EXPIRED refreshes once and retries once", async () => {
    let calls = 0;
    const adapter = fakeAdapter(async () => {
      if (calls++ === 0) throw new PlatformError("AUTH_EXPIRED", "expired");
      return { externalPostId: "vid2" };
    });
    const { run, stores } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(adapter.refreshToken).toHaveBeenCalledTimes(1);
    expect(stores.A!.markPublished).toHaveBeenCalledWith("target_a", "vid2", undefined);
  });

  it("marks the account expired when the refresh is rejected", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("AUTH_EXPIRED", "expired");
    });
    adapter.refreshToken.mockRejectedValue(new PlatformError("AUTH_EXPIRED", "revoked"));
    const { run, stores } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(stores.A!.markAccountExpired).toHaveBeenCalledWith("acct_a");
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "AUTH_EXPIRED", "revoked", null);
  });

  it("never logs a token", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("RATE_LIMITED", "slow down");
    });
    const { run, logs } = setup({ A: [record()] }, adapter);
    await run(job("A")).catch(() => {});
    const out = JSON.stringify(logs);
    for (const secret of [ACCESS, REFRESH, NEW_ACCESS]) expect(out).not.toContain(secret);
  });
});

describe("publish idempotency and progress (resume, never re-upload)", () => {
  it("a target that already has a platform id is RESUMED with it, not uploaded again", async () => {
    const { run, adapter, stores } = setup({ A: [record({ status: "QUEUED", externalPostId: "v_pub_1" })] });
    await run(job("A"));
    expect(adapter.publish).toHaveBeenCalledOnce();
    expect(adapter.publish.mock.calls[0]![0].resumeExternalId).toBe("v_pub_1");
    expect(stores.A!.markPublished).toHaveBeenCalledWith("target_a", "vid1", "https://youtu.be/vid1");
  });

  it("saves each stage and the platform id as soon as the adapter reports them", async () => {
    const adapter = fakeAdapter(async ({ onProgress }) => {
      await onProgress?.("UPLOADING");
      await onProgress?.("PROCESSING", { externalPostId: "v_pub_2" });
      return { externalPostId: "post_2" };
    });
    const { run, stores } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(vi.mocked(stores.A!.setProgress).mock.calls).toEqual([
      ["target_a", "UPLOADING", undefined],
      ["target_a", "PROCESSING", "v_pub_2"],
    ]);
  });

  it("after a mid-processing AUTH_EXPIRED + refresh, the retry resumes the id from this attempt", async () => {
    let calls = 0;
    const adapter = fakeAdapter(async ({ onProgress, resumeExternalId }) => {
      calls += 1;
      if (calls === 1) {
        await onProgress?.("PROCESSING", { externalPostId: "v_pub_3" });
        throw new PlatformError("AUTH_EXPIRED", "expired");
      }
      expect(resumeExternalId).toBe("v_pub_3");
      return { externalPostId: "post_3" };
    });
    const { run, stores } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(calls).toBe(2);
    expect(stores.A!.markPublished).toHaveBeenCalledWith("target_a", "post_3", undefined);
  });
});

describe("handlePublish: error reporting", () => {
  const last = { attempts: MAX_PUBLISH_ATTEMPTS - 1 };

  it("an unexpected error on the last attempt is reported with ids only", async () => {
    const adapter = fakeAdapter(async () => {
      throw new Error(`socket hang up while sending ${ACCESS}`);
    });
    const { run, reportError } = setup({ A: [record(last)] }, adapter);
    await run(job("A"));
    expect(reportError).toHaveBeenCalledOnce();
    const [, context] = reportError.mock.calls[0]!;
    expect(context).toMatchObject({ job: "publish", errorType: "UNKNOWN", postTargetId: "target_a", workspaceId: "A", platform: "YOUTUBE" });
    expect(JSON.stringify(context)).not.toContain(ACCESS);
  });

  it("known platform errors aren't reported: they're expected and shown to the user", async () => {
    const adapter = fakeAdapter(async () => {
      throw new PlatformError("INVALID_MEDIA", "Video too long");
    });
    const { run, reportError } = setup({ A: [record(last)] }, adapter);
    await run(job("A"));
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe("handlePublish: deleted video", () => {
  it("a retry after the video was deleted fails clearly and never calls the platform", async () => {
    const { run, stores, adapter } = setup({ A: [record({ status: "FAILED", videoDeleted: true })] });
    await run(job("A"));
    expect(adapter.publish).not.toHaveBeenCalled();
    expect(stores.A!.markPosting).not.toHaveBeenCalled();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "INVALID_MEDIA", expect.stringContaining("deleted from your library"), "video_deleted");
  });
});

describe("handlePublish: plan limits", () => {
  const answer = (plan: string, postsUsedBefore: number, paidWithCredit = false) => ({ plan, postsUsedBefore, paidWithCredit });

  it("with billing off, the plan isn't checked and the post goes out", async () => {
    const { run, stores } = setup({ A: [record()] }, undefined, false, answer("FREE", 500));
    await run(job("A"));
    expect(stores.A!.planCheck).not.toHaveBeenCalled();
    expect(stores.A!.markPublished).toHaveBeenCalled();
  });

  it("the 10th Free post of the month is published", async () => {
    const { run, stores } = setup({ A: [record()] }, undefined, true, answer("FREE", 9));
    await run(job("A"));
    expect(stores.A!.markPublished).toHaveBeenCalled();
  });

  it("a post over the limit fails with the upgrade message and nothing reaches the platform", async () => {
    const { run, stores, adapter } = setup({ A: [record()] }, undefined, true, answer("FREE", 10));
    await run(job("A"));
    expect(adapter.publish).not.toHaveBeenCalled();
    expect(stores.A!.markPosting).not.toHaveBeenCalled();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "UNKNOWN", expect.stringContaining("Upgrade or buy credits"), "plan_limit");
  });

  it("a post a credit paid for is published", async () => {
    const { run, stores } = setup({ A: [record()] }, undefined, true, answer("FREE", 40, true));
    await run(job("A"));
    expect(stores.A!.markPublished).toHaveBeenCalled();
  });
});

describe("handlePublish: error codes (stored on the target, logged without tokens)", () => {
  const TIKTOK_TOKEN = "act.TIKTOK-ACCESS-SECRET-123456";
  const lastFailLog = (logs: unknown[]) => logs.filter((l) => (l as { msg: string }).msg === "publish: failed").pop() as Record<string, unknown>;

  it("stores TikTok's code and logs it with TikTok's message, redacting token-shaped text", async () => {
    const adapter = fakeAdapter(async () => {
      throw mapTikTokError("unaudited_client_can_only_post_to_private_accounts", {
        httpStatus: 403,
        platformMessage: `Unaudited apps post privately. Bearer ${TIKTOK_TOKEN} | log_id 2026122513044801`,
      });
    });
    const { run, stores, logs } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(stores.A!.markError).toHaveBeenCalledWith(
      "target_a",
      "FAILED",
      "INVALID_MEDIA",
      expect.stringContaining("Only me"),
      "unaudited_client_can_only_post_to_private_accounts",
    );
    const log = lastFailLog(logs);
    expect(log.platformCode).toBe("unaudited_client_can_only_post_to_private_accounts");
    expect(log.platformMessage).toContain("log_id 2026122513044801");
    expect(JSON.stringify(logs)).not.toContain(TIKTOK_TOKEN);
  });

  it("a token that won't decrypt fails with token_decrypt_failed and nothing reaches the platform", async () => {
    const { run, stores, adapter, logs } = setup({ A: [record()] }, undefined, false, undefined, {
      decrypt: () => {
        throw new Error("Unsupported state or unable to authenticate data");
      },
    });
    await run(job("A"));
    expect(adapter.publish).not.toHaveBeenCalled();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "UNKNOWN", expect.stringContaining("Reconnect"), "token_decrypt_failed");
    expect(lastFailLog(logs).platformCode).toBe("token_decrypt_failed");
  });

  it("a storage URL that can't be signed fails with storage_sign_failed", async () => {
    const { run, stores, adapter } = setup({ A: [record()] }, undefined, false, undefined, {
      signVideoUrl: async () => {
        throw new Error("R2_ACCOUNT_ID is not set");
      },
    });
    await run(job("A"));
    expect(adapter.publish).not.toHaveBeenCalled();
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "UNKNOWN", expect.stringContaining("storage"), "storage_sign_failed");
  });

  it("a platform the worker has no settings for fails with adapter_not_configured", async () => {
    const tiktok = record();
    tiktok.account.platform = "TIKTOK";
    const { run, stores } = setup({ A: [tiktok] });
    await run(job("A"));
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "UNKNOWN", expect.any(String), "adapter_not_configured");
  });

  it("anything unexpected is stored by its error name, never its message", async () => {
    const signed = "https://r2.example/v.mp4?X-Amz-Signature=SIGNED-SECRET";
    const adapter = fakeAdapter(async () => {
      throw new TypeError(`Failed to parse URL from ${signed}`);
    });
    const { run, stores, logs } = setup({ A: [record()] }, adapter);
    await run(job("A"));
    expect(stores.A!.markError).toHaveBeenCalledWith("target_a", "FAILED", "UNKNOWN", expect.any(String), "unexpected_TypeError");
    expect(JSON.stringify(logs)).not.toContain("SIGNED-SECRET");
  });
});
