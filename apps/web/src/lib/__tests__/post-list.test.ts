import { describe, expect, it, vi } from "vitest";

vi.mock("../queue", () => ({ getQueue: () => ({ enqueue: vi.fn() }) }));
vi.mock("@vywal/db", () => ({ workspaceDb: vi.fn() }));

const { REFRESH_TOO_SOON, refreshLimitKey, refreshPostStats, retryTarget, setPostArchived, statsPostsWhere } = await import("../post-list");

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
        allow: async () => true,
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

  it("allows one refresh per post per 10 minutes, then says when to try again", async () => {
    // The real limiter's rule: one hit counted per key, in a window starting at the first hit.
    const hits = new Map<string, { start: number; n: number }>();
    const allow = async (postId: string, now: Date) => {
      const key = refreshLimitKey("ws_a", postId);
      const h = hits.get(key);
      if (!h || now.getTime() - h.start >= 10 * 60_000) hits.set(key, { start: now.getTime(), n: 1 });
      else h.n += 1;
      return hits.get(key)!.n <= 1;
    };
    const { deps: d, enqueue } = deps("ws_a");
    const at = (min: number) => ({ ...d, allow, now: () => Date.UTC(2026, 11, 15, 12, min) });
    expect(await refreshPostStats(editorA, "p_a", at(0))).toMatchObject({ ok: true });
    expect(await refreshPostStats(editorA, "p_a", at(9))).toEqual({ ok: false, status: 429, error: REFRESH_TOO_SOON });
    expect(await refreshPostStats(editorA, "p_a", at(10))).toMatchObject({ ok: true });
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it("keys the limit to the workspace and the post", () => {
    expect(refreshLimitKey("ws_a", "p1")).not.toBe(refreshLimitKey("ws_b", "p1"));
    expect(refreshLimitKey("ws_a", "p1")).not.toBe(refreshLimitKey("ws_a", "p2"));
    expect(refreshLimitKey("ws_a", "p1")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("Remove from Vywal and Restore", () => {
  /** Each workspace's posts; a store only sees its own, like workspaceDb. */
  function archiveStore(ws: string) {
    const posts: Record<string, { id: string; archivedAt: Date | null; inFlight: number; targets: { archivedAt: Date | null }[] }[]> = {
      ws_a: [
        { id: "p_live", archivedAt: null, inFlight: 0, targets: [{ archivedAt: null }, { archivedAt: null }] },
        { id: "p_busy", archivedAt: null, inFlight: 1, targets: [{ archivedAt: null }] },
      ],
      ws_b: [{ id: "p_b", archivedAt: null, inFlight: 0, targets: [{ archivedAt: null }] }],
    };
    const own = posts[ws]!;
    const setArchived = vi.fn(async (id: string, at: Date | null) => {
      const p = own.find((x) => x.id === id);
      if (!p) return;
      p.archivedAt = at;
      for (const t of p.targets) t.archivedAt = at;
    });
    return {
      posts,
      setArchived,
      store: { find: async (id: string) => own.find((x) => x.id === id) ?? null, setArchived },
    };
  }
  const NOW = new Date("2026-12-27T10:00:00Z");

  it("removes a post and all its accounts, and restores them", async () => {
    const { posts, store } = archiveStore("ws_a");
    expect(await setPostArchived(editorA, "p_live", true, store, NOW)).toEqual({ ok: true });
    expect(posts.ws_a![0]).toMatchObject({ archivedAt: NOW, targets: [{ archivedAt: NOW }, { archivedAt: NOW }] });
    expect(await setPostArchived(editorA, "p_live", false, store, NOW)).toEqual({ ok: true });
    expect(posts.ws_a![0]).toMatchObject({ archivedAt: null, targets: [{ archivedAt: null }, { archivedAt: null }] });
  });

  it("a second tap changes nothing", async () => {
    const { store, setArchived } = archiveStore("ws_a");
    await setPostArchived(editorA, "p_live", true, store, NOW);
    await setPostArchived(editorA, "p_live", true, store, new Date(NOW.getTime() + 60_000));
    expect(setArchived).toHaveBeenCalledOnce();
  });

  it("won't remove a post that is still publishing, and only editors can remove", async () => {
    const { store, setArchived } = archiveStore("ws_a");
    expect(await setPostArchived(editorA, "p_busy", true, store, NOW)).toMatchObject({ ok: false, status: 409 });
    expect(await setPostArchived(viewerA, "p_live", true, store, NOW)).toMatchObject({ ok: false, status: 403 });
    expect(setArchived).not.toHaveBeenCalled();
  });

  it("workspace isolation: A can't remove or restore B's post", async () => {
    const { posts, store, setArchived } = archiveStore("ws_a");
    expect(await setPostArchived(editorA, "p_b", true, store, NOW)).toMatchObject({ ok: false, status: 404 });
    expect(await setPostArchived(editorA, "p_b", false, store, NOW)).toMatchObject({ ok: false, status: 404 });
    expect(setArchived).not.toHaveBeenCalled();
    expect(posts.ws_b![0]!.archivedAt).toBeNull();
  });
});

describe("Stats picker filter", () => {
  it("leaves removed posts out unless asked, and only lists posts that went live", () => {
    expect(statsPostsWhere({})).toEqual({ AND: [{ targets: { some: { status: "PUBLISHED" } } }, { archivedAt: null }] });
    expect(statsPostsWhere({ includeRemoved: true })).toEqual({ AND: [{ targets: { some: { status: "PUBLISHED" } } }] });
  });

  it("searches the title and the caption, ignoring case", () => {
    const and = statsPostsWhere({ q: "  Jollof " }).AND;
    expect(and.at(-1)).toEqual({
      OR: [{ sharedTitle: { contains: "Jollof", mode: "insensitive" } }, { sharedCaption: { contains: "Jollof", mode: "insensitive" } }],
    });
    expect(statsPostsWhere({ q: "   " }).AND).toHaveLength(2);
  });
});
