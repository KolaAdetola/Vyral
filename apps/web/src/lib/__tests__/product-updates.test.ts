/**
 * Product update emails can be turned off from the signed link in every one of them, with no
 * sign-in. A user link is signed with its own key, so it can't be forged, reused for someone else,
 * or swapped with a waitlist link. Also: the Overview's "Needs attention" rules.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { unsubscribeHeaders, unsubscribeLink, unsubscribeSecret, unsubscribeSignature } from "@vywal/shared/server";
import type { AdminStats } from "@vywal/db";

const updates = vi.hoisted(() => ({ set: vi.fn<(id: string, on: boolean) => Promise<void>>(async () => {}) }));
const waitlist = vi.hoisted(() => ({ unsubscribe: vi.fn(async () => ({ ok: true })) }));
vi.mock("@vywal/db", () => ({
  prisma: {
    user: {
      updateMany: (a: { where: { id: string }; data: { productUpdates: boolean } }) => updates.set(a.where.id, a.data.productUpdates),
    },
  },
}));
vi.mock("@/lib/waitlist", () => ({
  prismaWaitlistStore: {},
  unsubscribe: waitlist.unsubscribe,
  unsubscribeSecret: () => "waitlist-secret",
}));

const { unsubscribeUser, userUnsubscribeLinkIsValid } = await import("../product-updates");
const { POST, GET } = await import("../../app/api/unsubscribe/route");
const { attentionItems, queueStatus } = await import("../admin-attention");

const ENV = { AUTH_SECRET: "test-secret-at-least-32-characters-long!!" };
const userSecret = unsubscribeSecret(ENV, "user");
const deps = { store: updates, secret: () => userSecret };

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", ENV.AUTH_SECRET);
  updates.set.mockClear();
  waitlist.unsubscribe.mockClear();
});

describe("unsubscribing from product updates", () => {
  it("turns productUpdates off for the signed user", async () => {
    expect(await unsubscribeUser(deps, "u1", unsubscribeSignature(userSecret, "u1"))).toEqual({ ok: true });
    expect(updates.set).toHaveBeenCalledWith("u1", false);
  });

  it("refuses a forged, reused or waitlist-signed link", async () => {
    const waitlistSigned = unsubscribeSignature(unsubscribeSecret(ENV, "waitlist"), "u1");
    for (const [id, sig] of [
      ["u1", "not-a-signature"],
      ["u2", unsubscribeSignature(userSecret, "u1")], // another user's signature
      ["u1", waitlistSigned],
      ["", unsubscribeSignature(userSecret, "")],
      ["u1", undefined],
    ] as const) {
      expect(await unsubscribeUser(deps, id, sig), `${id}/${sig}`).toEqual({ ok: false, error: "invalid_link" });
    }
    expect(updates.set).not.toHaveBeenCalled();
    expect(userUnsubscribeLinkIsValid(deps, "x".repeat(65), unsubscribeSignature(userSecret, "x".repeat(65)))).toBe(false);
  });

  it("uses different keys for user and waitlist links", () => {
    expect(unsubscribeSecret(ENV, "user")).not.toBe(unsubscribeSecret(ENV, "waitlist"));
  });

  it("the link and one-click header point at the user kind", () => {
    const link = unsubscribeLink("https://vywal.example", userSecret, "u1", "user");
    expect(link).toMatch(/^https:\/\/vywal\.example\/unsubscribe\?id=u1&t=[\w-]+&k=user$/);
    const headers = unsubscribeHeaders("https://vywal.example", userSecret, "u1", "user");
    expect(headers["List-Unsubscribe"]).toMatch(/^<https:\/\/vywal\.example\/api\/unsubscribe\?id=u1&t=[\w-]+&k=user>$/);
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  describe("POST /api/unsubscribe (one-click from the inbox)", () => {
    const post = (qs: string) => POST(new NextRequest(`https://vywal.example/api/unsubscribe?${qs}`, { method: "POST" }));

    it("with k=user, turns updates off and never touches the waitlist", async () => {
      const res = await post(`id=u1&t=${unsubscribeSignature(userSecret, "u1")}&k=user`);
      expect(res.status).toBe(200);
      expect(updates.set).toHaveBeenCalledWith("u1", false);
      expect(waitlist.unsubscribe).not.toHaveBeenCalled();
    });

    it("refuses a bad user link with a 400", async () => {
      expect((await post("id=u1&t=forged&k=user")).status).toBe(400);
      expect(updates.set).not.toHaveBeenCalled();
    });

    it("without k, is a waitlist unsubscribe as before", async () => {
      await post("id=w1&t=abc");
      expect(waitlist.unsubscribe).toHaveBeenCalledWith(expect.anything(), "w1", "abc");
      expect(updates.set).not.toHaveBeenCalled();
    });

    it("GET only forwards to the confirm page, so a link scanner can't unsubscribe anyone", async () => {
      const res = GET(new NextRequest("https://vywal.example/api/unsubscribe?id=u1&t=abc&k=user&extra=1"));
      expect(res.headers.get("location")).toBe("https://vywal.example/unsubscribe?id=u1&t=abc&k=user");
      expect(updates.set).not.toHaveBeenCalled();
    });
  });
});

describe("the Overview's Needs attention list", () => {
  const NOW = "2027-01-15T12:00:00.000Z";
  const healthy = (): AdminStats =>
    ({
      generatedAt: NOW,
      users: { unverified: 0 },
      posts: { failed: 0, topErrors: [] },
      accounts: { disconnectedOrExpired: 0 },
      health: {
        available: true,
        queued: 0,
        scheduled: 0,
        active: 0,
        failed: 0,
        stalled: false,
        lastHeartbeat: "2027-01-15T11:58:00.000Z",
        lastCompleted: null,
        failedJobs: [],
      },
    }) as unknown as AdminStats;

  it("is empty (All clear) when nothing is wrong", () => {
    expect(attentionItems(healthy())).toEqual([]);
    expect(queueStatus(healthy())).toBe("ok");
  });

  it("flags a silent worker with how long, and the jobs waiting on it", () => {
    const s = healthy();
    s.health.lastHeartbeat = "2027-01-15T11:20:00.000Z";
    s.health.queued = 4;
    const items = attentionItems(s, (h) => `${h}?range=7d`);
    expect(items.map((i) => [i.key, i.title, i.href])).toEqual([
      ["heartbeat", "Worker silent for 40 min", "/admin/health?range=7d"],
      ["queued", "4 jobs waiting", "/admin/health?range=7d"],
    ]);
    expect(queueStatus(s)).toBe("attention");
  });

  it("never flags jobs scheduled for later, even while the worker is asleep", () => {
    const s = healthy();
    s.health.scheduled = 2; // a paused campaign's 00:05 resume
    s.health.lastHeartbeat = null; // the Render worker sleeps when idle
    expect(attentionItems(s).map((i) => i.key)).toEqual(["heartbeat"]);
  });

  it("doesn't flag queued jobs while the worker is healthy and keeping up", () => {
    const s = healthy();
    s.health.queued = 2;
    expect(attentionItems(s)).toEqual([]);
  });

  it("lists failed jobs, failed posts with the top error, broken accounts and unverified users, each linked", () => {
    const s = healthy();
    s.health.failed = 1;
    s.posts.failed = 3;
    s.posts.topErrors = [{ code: "AUTH_EXPIRED", count: 2 }];
    s.accounts.disconnectedOrExpired = 2;
    s.users.unverified = 1;
    const items = attentionItems(s);
    expect(items.map((i) => [i.key, i.href])).toEqual([
      ["failed-jobs", "/admin/health"],
      ["failed-targets", "/admin/posts"],
      ["accounts", "/admin/usage"],
      ["unverified", "/admin/users"],
    ]);
    expect(items[1]!.detail).toBe("Most common error: AUTH_EXPIRED (2).");
    expect(items[0]!.title).toBe("1 failed job");
  });

  it("says when the queue can't be read at all", () => {
    const s = healthy();
    s.health.available = false;
    expect(attentionItems(s).map((i) => i.key)).toEqual(["queue"]);
    expect(queueStatus(s)).toBe("attention");
  });
});
