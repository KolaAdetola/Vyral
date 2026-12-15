import { describe, expect, it, vi } from "vitest";
import { PlatformError, type CreatorInfo } from "@vywal/shared";
import { createPost, type PostDeps, type PostStore } from "../posts";

vi.mock("../queue", () => ({ getQueue: () => ({ enqueue: vi.fn() }) }));
vi.mock("../tiktok-session", () => ({ freshTikTokCredentials: vi.fn() }));

const CREATOR: CreatorInfo = {
  nickname: "mock_creator",
  privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: true,
  maxVideoDurationSec: 600,
  canPostNow: true,
};

/** Two workspaces' rows; each store only sees its own, like workspaceDb. */
const DATA = {
  ws_a: {
    videos: [{ id: "vid_a", durationSec: 30 }],
    accounts: [
      { id: "acc_a", platform: "TIKTOK", status: "ACTIVE" },
      { id: "acc_a_exp", platform: "TIKTOK", status: "EXPIRED" },
      { id: "yt_a", platform: "YOUTUBE", status: "ACTIVE" },
      { id: "yt_a_exp", platform: "YOUTUBE", status: "EXPIRED" },
    ],
  },
  ws_b: {
    videos: [{ id: "vid_b", durationSec: 30 }],
    accounts: [
      { id: "acc_b", platform: "TIKTOK", status: "ACTIVE" },
      { id: "yt_b", platform: "YOUTUBE", status: "ACTIVE" },
    ],
  },
};

function deps(
  workspaceId: "ws_a" | "ws_b",
  creator: Partial<CreatorInfo> | Error = {},
  billing: { enabled?: boolean; plan?: string; credits?: number; usedThisMonth?: number } = {},
) {
  const posts: { id: string; requestId: string; targets: { id: string; idempotencyKey: string; status: string }[]; data: unknown; paidWithCredit: boolean }[] = [];
  const ws = { plan: billing.plan ?? "FREE", creditBalance: billing.credits ?? 0, earlierPosts: billing.usedThisMonth ?? 0 };
  const store: PostStore = {
    findPostByRequestId: async (r) => posts.find((p) => p.requestId === r) ?? null,
    findReadyVideo: async (id) => DATA[workspaceId].videos.find((v) => v.id === id) ?? null,
    findAccount: async (id) => DATA[workspaceId].accounts.find((a) => a.id === id) ?? null,
    createPost: async (data, decide) => {
      const decision = decide({
        plan: ws.plan,
        creditBalance: ws.creditBalance,
        postsUsedThisMonth: ws.earlierPosts + posts.filter((x) => !x.paidWithCredit).length,
      });
      if (!decision.ok) return { blocked: decision.reason };
      if (decision.charge === "credit") ws.creditBalance -= 1;
      const p = {
        id: `post_${posts.length + 1}`,
        requestId: data.clientRequestId,
        data,
        paidWithCredit: decision.charge === "credit",
        targets: data.targets.map((_, i) => ({ id: `t_${posts.length + 1}_${i}`, idempotencyKey: `idem_${posts.length + 1}_${i}`, status: "QUEUED" })),
      };
      posts.push(p);
      return p;
    },
  };
  const d: PostDeps & { enqueue: ReturnType<typeof vi.fn>; creatorInfo: ReturnType<typeof vi.fn> } = {
    store,
    creatorInfo: vi.fn(async () => {
      if (creator instanceof Error) throw creator;
      return { ...CREATOR, ...creator };
    }),
    enqueue: vi.fn(async () => {}),
    billingEnabled: billing.enabled ?? false,
  };
  return { d, posts, ws };
}

const ctxA = { userId: "user_a", workspaceId: "ws_a", role: "EDITOR" as const };
const OPTIONS = { privacyLevel: "SELF_ONLY", userConsented: true };
const body = (over: object = {}, target: object = {}) => ({
  requestId: "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b",
  videoId: "vid_a",
  sharedCaption: "hello",
  targets: [{ socialAccountId: "acc_a", platform: "TIKTOK", platformOptions: OPTIONS, ...target }],
  ...over,
});

describe("createPost", () => {
  it("creates one post with one target and enqueues exactly one job for it", async () => {
    const { d, posts } = deps("ws_a");
    const r = await createPost(ctxA, body(), d);
    expect(r).toMatchObject({ ok: true, created: true, postId: "post_1" });
    expect(posts).toHaveLength(1);
    expect(d.enqueue).toHaveBeenCalledOnce();
    expect(d.enqueue).toHaveBeenCalledWith({ id: "t_1_0", idempotencyKey: "idem_1_0", status: "QUEUED" });
  });

  it("the same Publish click twice returns the same post (no second post)", async () => {
    const { d, posts } = deps("ws_a");
    await createPost(ctxA, body(), d);
    const again = await createPost(ctxA, body(), d);
    expect(again).toMatchObject({ ok: true, created: false, postId: "post_1" });
    expect(posts).toHaveLength(1);
  });

  it("rejects another workspace's video or account as not found, and enqueues nothing", async () => {
    const { d, posts } = deps("ws_a");
    expect(await createPost(ctxA, body({ videoId: "vid_b" }), d)).toMatchObject({ ok: false, status: 404 });
    expect(await createPost(ctxA, body({}, { socialAccountId: "acc_b" }), d)).toMatchObject({ ok: false, status: 404 });
    expect(posts).toHaveLength(0);
    expect(d.enqueue).not.toHaveBeenCalled();
  });

  it("ignores a workspaceId in the body", async () => {
    const { d } = deps("ws_a");
    const r = await createPost(ctxA, body({ workspaceId: "ws_b", videoId: "vid_b" }), d);
    expect(r).toMatchObject({ ok: false, status: 404 });
  });

  it("viewers can't publish", async () => {
    const { d } = deps("ws_a");
    expect(await createPost({ ...ctxA, role: "VIEWER" }, body(), d)).toMatchObject({ ok: false, status: 403 });
  });

  it("runs the shared schema: no privacy, no consent, branded+private are all refused", async () => {
    const { d } = deps("ws_a");
    for (const platformOptions of [{ userConsented: true }, { privacyLevel: "SELF_ONLY" }, { ...OPTIONS, commercialContent: true, brandedContent: true }]) {
      expect(await createPost(ctxA, body({}, { platformOptions }), d)).toMatchObject({ ok: false, status: 400 });
    }
    expect(d.creatorInfo).not.toHaveBeenCalled();
  });

  it("re-checks creator_info on the server: privacy offered, duration, can post now", async () => {
    expect(await createPost(ctxA, body(), deps("ws_a", { privacyLevelOptions: ["PUBLIC_TO_EVERYONE"] }).d)).toMatchObject({ ok: false, status: 400 });
    expect(await createPost(ctxA, body(), deps("ws_a", { maxVideoDurationSec: 10 }).d)).toMatchObject({ ok: false, status: 400 });
    expect(await createPost(ctxA, body(), deps("ws_a", { canPostNow: false }).d)).toMatchObject({ ok: false, status: 409 });
    const expired = await createPost(ctxA, body(), deps("ws_a", new PlatformError("AUTH_EXPIRED", "Reconnect")).d);
    expect(expired).toMatchObject({ ok: false, errorType: "AUTH_EXPIRED" });
  });

  it("an expired account must be reconnected first", async () => {
    const { d } = deps("ws_a");
    expect(await createPost(ctxA, body({}, { socialAccountId: "acc_a_exp" }), d)).toMatchObject({ ok: false, status: 409, errorType: "AUTH_EXPIRED" });
  });

  it("stores interactions the creator disabled as off, even if ticked", async () => {
    const { d, posts } = deps("ws_a");
    await createPost(ctxA, body({}, { platformOptions: { ...OPTIONS, allowComment: true, allowStitch: true } }), d);
    const stored = (posts[0]!.data as { targets: { platformOptions: Record<string, unknown> }[] }).targets[0]!.platformOptions;
    expect(stored).toMatchObject({ allowComment: true, allowStitch: false, privacyLevel: "SELF_ONLY" });
  });
});

describe("createPost with YouTube", () => {
  const YT = { socialAccountId: "yt_a", platform: "YOUTUBE", platformOptions: { privacyStatus: "unlisted", madeForKids: false } };
  const TT = { socialAccountId: "acc_a", platform: "TIKTOK", platformOptions: OPTIONS };
  const ytBody = (over: object = {}, targets: object[] = [YT]) =>
    ({ ...body(), sharedTitle: "My clip", targets, ...over });

  it("publishes to YouTube and TikTok in one post: one target and one job each", async () => {
    const { d, posts } = deps("ws_a");
    const r = await createPost(ctxA, ytBody({}, [YT, { ...TT, captionOverride: "short one for TikTok" }]), d);
    expect(r).toMatchObject({ ok: true, created: true });
    expect(d.enqueue).toHaveBeenCalledTimes(2);
    const data = posts[0]!.data as { sharedTitle: string; targets: Record<string, unknown>[] };
    expect(data.sharedTitle).toBe("My clip");
    expect(data.targets[0]).toEqual({
      socialAccountId: "yt_a",
      captionOverride: undefined,
      titleOverride: undefined,
      platformOptions: { privacyStatus: "unlisted", madeForKids: false },
    });
    expect(data.targets[1]).toMatchObject({ socialAccountId: "acc_a", captionOverride: "short one for TikTok" });
    // creator_info is a TikTok rule only.
    expect(d.creatorInfo).toHaveBeenCalledOnce();
  });

  it("YouTube needs a title, shared or its own", async () => {
    const { d } = deps("ws_a");
    expect(await createPost(ctxA, ytBody({ sharedTitle: "  " }), d)).toMatchObject({ ok: false, status: 400, error: "YouTube needs a title" });
    const own = await createPost(ctxA, ytBody({ sharedTitle: undefined }, [{ ...YT, titleOverride: "Own title" }]), d);
    expect(own.ok).toBe(true);
  });

  it("refuses titles over 100 characters and < or > in YouTube text", async () => {
    const { d } = deps("ws_a");
    expect((await createPost(ctxA, ytBody({ sharedTitle: "x".repeat(101) }), d)).ok).toBe(false);
    expect(await createPost(ctxA, ytBody({ sharedCaption: "a <b> c" }), d)).toMatchObject({ ok: false, status: 400 });
    expect(d.enqueue).not.toHaveBeenCalled();
  });

  it("refuses an unknown visibility and the same account twice", async () => {
    const { d } = deps("ws_a");
    expect((await createPost(ctxA, ytBody({}, [{ ...YT, platformOptions: { privacyStatus: "everyone" } }]), d)).ok).toBe(false);
    expect(await createPost(ctxA, ytBody({}, [YT, YT]), d)).toMatchObject({ ok: false, error: "Each account can only be picked once" });
  });

  it("refuses a YouTube target without the made-for-kids answer: Vywal never answers it for the creator", async () => {
    const { d, posts } = deps("ws_a");
    const r = await createPost(ctxA, ytBody({}, [{ ...YT, platformOptions: { privacyStatus: "public" } }]), d);
    expect(r).toMatchObject({ ok: false, status: 400, error: "Say whether this video is made for kids. YouTube requires an answer." });
    expect(posts).toHaveLength(0);
    const yes = await createPost(ctxA, ytBody({}, [{ ...YT, platformOptions: { privacyStatus: "public", madeForKids: true } }]), d);
    expect(yes.ok).toBe(true);
    expect((posts[0]!.data as { targets: { platformOptions: unknown }[] }).targets[0]!.platformOptions).toEqual({ privacyStatus: "public", madeForKids: true });
  });

  it("an expired channel must be reconnected first", async () => {
    const { d } = deps("ws_a");
    const r = await createPost(ctxA, ytBody({}, [{ ...YT, socialAccountId: "yt_a_exp" }]), d);
    expect(r).toMatchObject({ ok: false, status: 409, errorType: "AUTH_EXPIRED", error: "Reconnect this YouTube account first." });
  });

  it("workspace isolation: another workspace's channel is not found, and nothing is created", async () => {
    const { d, posts } = deps("ws_a");
    const r = await createPost(ctxA, ytBody({}, [YT, { ...YT, socialAccountId: "yt_b" }]), d);
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(posts).toHaveLength(0);
    expect(d.enqueue).not.toHaveBeenCalled();
  });

  it("a TikTok account id sent as YouTube is refused", async () => {
    const { d } = deps("ws_a");
    expect(await createPost(ctxA, ytBody({}, [{ ...YT, socialAccountId: "acc_a" }]), d)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("createPost: plan limits", () => {
  // Each Publish click carries its own request id.
  const click = (n: number) => body({ requestId: `6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a${String(n).padStart(2, "0")}` });

  it("billing off (the beta): nothing is blocked and no credit is spent, even far over the limit", async () => {
    const { d, posts, ws } = deps("ws_a", {}, { enabled: false, usedThisMonth: 50, credits: 3 });
    expect(await createPost(ctxA, click(1), d)).toMatchObject({ ok: true });
    expect(posts[0]!.paidWithCredit).toBe(false);
    expect(ws.creditBalance).toBe(3);
  });

  it("billing on: the 10th Free post goes through, the 11th is refused with the upgrade error", async () => {
    const { d, posts } = deps("ws_a", {}, { enabled: true, usedThisMonth: 9 });
    expect(await createPost(ctxA, click(1), d)).toMatchObject({ ok: true });
    const r = await createPost(ctxA, click(2), d);
    expect(r).toMatchObject({ ok: false, status: 402, errorType: "PLAN_LIMIT" });
    expect(r).toMatchObject({ error: expect.stringContaining("all 10 posts on the Free plan") });
    expect(posts).toHaveLength(1);
    expect(d.enqueue).toHaveBeenCalledOnce();
  });

  it("billing on: credits are spent only once the allowance is used up, then it stops", async () => {
    const { d, posts, ws } = deps("ws_a", {}, { enabled: true, usedThisMonth: 9, credits: 2 });
    await createPost(ctxA, click(1), d); // allowance (10 of 10)
    await createPost(ctxA, click(2), d); // credit
    await createPost(ctxA, click(3), d); // credit
    expect(posts.map((p) => p.paidWithCredit)).toEqual([false, true, true]);
    expect(ws.creditBalance).toBe(0);
    expect(await createPost(ctxA, click(4), d)).toMatchObject({ ok: false, errorType: "PLAN_LIMIT" });
  });

  it("the same Publish click again isn't charged twice", async () => {
    const { d, posts, ws } = deps("ws_a", {}, { enabled: true, usedThisMonth: 10, credits: 1 });
    await createPost(ctxA, click(1), d);
    expect(await createPost(ctxA, click(1), d)).toMatchObject({ ok: true, created: false });
    expect(posts).toHaveLength(1);
    expect(ws.creditBalance).toBe(0);
  });

  it("Manager has no monthly limit", async () => {
    const { d } = deps("ws_a", {}, { enabled: true, plan: "MANAGER", usedThisMonth: 10_000 });
    expect(await createPost(ctxA, click(1), d)).toMatchObject({ ok: true });
  });
});
