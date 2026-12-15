import { describe, expect, it, vi } from "vitest";

vi.mock("../queue", () => ({ getQueue: () => ({ enqueue: vi.fn() }) }));
vi.mock("@vywal/db", () => ({ workspaceDb: vi.fn() }));

const { refreshPostStats, retryTarget } = await import("../post-list");

/** Each workspace's targets; a store only sees its own, like workspaceDb. */
const DATA: Record<string, { id: string; postId: string; status: string; idempotencyKey: string; accountStatus: string; platform: string }[]> = {
  ws_a: [
    { id: "t_fail", postId: "p_a", status: "FAILED", idempotencyKey: "k1", accountStatus: "ACTIVE", platform: "YOUTUBE" },
    { id: "t_pub", postId: "p_a", status: "PUBLISHED", idempotencyKey: "k2", accountStatus: "ACTIVE", platform: "TIKTOK" },
    { id: "t_exp", postId: "p_a", status: "FAILED", idempotencyKey: "k3", accountStatus: "EXPIRED", platform: "TIKTOK" },
  ],
  ws_b: [{ id: "t_b", postId: "p_b", status: "FAILED", idempotencyKey: "kb", accountStatus: "ACTIVE", platform: "YOUTUBE" }],
};

function retryDeps(ws: string) {
  const rows = DATA[ws]!.map((r) => ({ ...r }));
  const enqueue = vi.fn(async () => {});
  return {
    rows,
    enqueue,
    deps: {
      enqueue,
      store: {
        findTarget: async (postId: string, id: string) => rows.find((r) => r.id === id && r.postId === postId) ?? null,
        requeue: async (id: string) => {
          const r = rows.find((x) => x.id === id && x.status === "FAILED");
          if (!r) return 0;
          r.status = "QUEUED";
          return 1;
        },
      },
    },
  };
}

const editorA = { userId: "u", workspaceId: "ws_a", role: "EDITOR" as const };
const viewerA = { ...editorA, role: "VIEWER" as const };

describe("Retry a failed account", () => {
  it("requeues it with the same idempotency key and enqueues one publish job", async () => {
    const { deps, enqueue, rows } = retryDeps("ws_a");
    expect(await retryTarget(editorA, "p_a", "t_fail", deps)).toEqual({ ok: true });
    expect(rows[0]!.status).toBe("QUEUED");
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ id: "t_fail", idempotencyKey: "k1" }));
  });

  it("two taps: the second is refused and nothing is enqueued twice", async () => {
    const { deps, enqueue } = retryDeps("ws_a");
    await retryTarget(editorA, "p_a", "t_fail", deps);
    expect(await retryTarget(editorA, "p_a", "t_fail", deps)).toMatchObject({ ok: false, status: 409 });
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("only failed targets, only editors, and only once the account is reconnected", async () => {
    const { deps, enqueue } = retryDeps("ws_a");
    expect(await retryTarget(editorA, "p_a", "t_pub", deps)).toMatchObject({ ok: false, status: 409 });
    expect(await retryTarget(viewerA, "p_a", "t_fail", deps)).toMatchObject({ ok: false, status: 403 });
    expect(await retryTarget(editorA, "p_a", "t_exp", deps)).toMatchObject({
      ok: false,
      status: 409,
      errorType: "AUTH_EXPIRED",
      error: "Reconnect this TikTok account first.",
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("workspace isolation: A can't retry B's target, even with B's post id", async () => {
    const { deps, enqueue } = retryDeps("ws_a");
    expect(await retryTarget(editorA, "p_b", "t_b", deps)).toMatchObject({ ok: false, status: 404 });
    // A target id under a different post of the same workspace is also not found.
    expect(await retryTarget(editorA, "p_other", "t_fail", deps)).toMatchObject({ ok: false, status: 404 });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("Refresh stats", () => {
  const deps = (ws: string) => {
    const enqueue = vi.fn(async () => {});
    return {
      enqueue,
      deps: {
        enqueue,
        findPublishedTargets: async (postId: string) => DATA[ws]!.filter((r) => r.postId === postId && r.status === "PUBLISHED"),
        now: () => Date.UTC(2026, 11, 15, 12, 0),
      },
    };
  };

  it("queues one check per published account, keyed to a 15-minute window", async () => {
    const { deps: d, enqueue } = deps("ws_a");
    expect(await refreshPostStats(editorA, "p_a", d)).toEqual({ ok: true, queued: 1 });
    expect(enqueue).toHaveBeenCalledWith({ postTargetId: "t_pub", workspaceId: "ws_a" }, expect.stringMatching(/^metrics:t_pub:refresh:\d+$/));
    // Same window, same key: the queue treats the second tap as a no-op.
    await refreshPostStats(editorA, "p_a", { ...d, now: () => Date.UTC(2026, 11, 15, 12, 10) });
    const calls = enqueue.mock.calls as unknown as [unknown, string][];
    expect(calls[1]![1]).toBe(calls[0]![1]);
  });

  it("workspace isolation: A refreshing B's post finds nothing", async () => {
    const { deps: d, enqueue } = deps("ws_a");
    expect(await refreshPostStats(editorA, "p_b", d)).toMatchObject({ ok: false, status: 404 });
    expect(enqueue).not.toHaveBeenCalled();
  });
});
