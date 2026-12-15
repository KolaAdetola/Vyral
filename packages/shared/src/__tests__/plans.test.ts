import { describe, expect, it, vi } from "vitest";
import {
  CREDIT_PACK,
  PLANS,
  billingEnabled,
  canPublish,
  getPlan,
  postsUsedThisMonth,
  priceUsd,
  usageLabel,
  usageMonth,
} from "../plans";

const on = { billingEnabled: true };
const usage = (plan: string, postsUsedThisMonth: number, creditBalance = 0) => ({ plan, postsUsedThisMonth, creditBalance });

describe("PLANS", () => {
  it("has the agreed limits and naira prices", () => {
    expect(PLANS.FREE).toMatchObject({ priceNgn: 0, postsPerMonth: 10, maxConnectedAccounts: 2, maxWorkspaces: 1, seats: 1 });
    expect(PLANS.CREATOR).toMatchObject({ priceNgn: 5000, postsPerMonth: 60, maxConnectedAccounts: 5, statsHistory: true });
    expect(PLANS.MANAGER).toMatchObject({ priceNgn: 14000, postsPerMonth: null, maxConnectedAccounts: 25, maxWorkspaces: 10, seats: 5 });
    expect(CREDIT_PACK).toMatchObject({ priceNgn: 1500, posts: 10, expires: false });
  });

  it("an unknown plan falls back to Free, never to a bigger plan", () => {
    expect(getPlan({ plan: "CREATOR" }).name).toBe("Creator");
    expect(getPlan({ plan: "GOLD" }).key).toBe("FREE");
  });
});

describe("canPublish", () => {
  it("with billing off, everything goes through and nothing is charged", () => {
    expect(canPublish(usage("FREE", 999), { billingEnabled: false })).toEqual({ ok: true, charge: "none" });
  });

  it("reads BILLING_ENABLED, off unless exactly \"true\"", () => {
    expect(billingEnabled({})).toBe(false);
    expect(billingEnabled({ BILLING_ENABLED: "false" })).toBe(false);
    expect(billingEnabled({ BILLING_ENABLED: "1" })).toBe(false);
    expect(billingEnabled({ BILLING_ENABLED: "true" })).toBe(true);
    vi.stubEnv("BILLING_ENABLED", "");
    expect(canPublish(usage("FREE", 999))).toEqual({ ok: true, charge: "none" });
    vi.unstubAllEnvs();
  });

  it("uses the monthly allowance up to the plan's limit", () => {
    expect(canPublish(usage("FREE", 9), on)).toEqual({ ok: true, charge: "allowance" });
    expect(canPublish(usage("FREE", 10), on).ok).toBe(false);
    expect(canPublish(usage("CREATOR", 59), on)).toEqual({ ok: true, charge: "allowance" });
    expect(canPublish(usage("CREATOR", 60), on).ok).toBe(false);
    expect(canPublish(usage("MANAGER", 100_000), on)).toEqual({ ok: true, charge: "allowance" });
  });

  it("spends a credit only after the allowance is used up", () => {
    expect(canPublish(usage("FREE", 3, 5), on)).toEqual({ ok: true, charge: "allowance" });
    expect(canPublish(usage("FREE", 10, 5), on)).toEqual({ ok: true, charge: "credit" });
    expect(canPublish(usage("FREE", 10, 0), on)).toEqual({
      ok: false,
      reason: "You've used all 10 posts on the Free plan this month. Upgrade or buy credits to post more.",
    });
  });
});

describe("usageMonth (Lagos time, UTC+1)", () => {
  it("a month runs from midnight on the 1st in Lagos", () => {
    const { start, end } = usageMonth(new Date("2026-12-15T12:00:00Z"));
    expect(start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });

  it("rolls over at midnight Lagos time, not UTC", () => {
    // 23:30 UTC on 31 Dec is already 00:30 on 1 Jan in Lagos.
    expect(usageMonth(new Date("2026-12-31T23:30:00Z")).start.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(usageMonth(new Date("2026-12-31T22:59:59Z")).start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });

  it("handles February and the year end", () => {
    const feb = usageMonth(new Date("2027-02-10T00:00:00Z"));
    expect(feb.end.toISOString()).toBe("2027-02-28T23:00:00.000Z");
  });
});

describe("postsUsedThisMonth", () => {
  it("counts this month's posts that didn't use a credit", async () => {
    const count = vi.fn(async () => 4);
    expect(await postsUsedThisMonth({ post: { count } }, new Date("2026-12-15T12:00:00Z"))).toBe(4);
    expect(count).toHaveBeenCalledWith({
      where: {
        createdAt: { gte: new Date("2026-11-30T23:00:00Z"), lt: new Date("2026-12-31T23:00:00Z") },
        paidWithCredit: false,
      },
    });
  });

  it("with `before`, counts only posts made earlier in that month", async () => {
    const count = vi.fn(async () => 2);
    const before = new Date("2026-12-10T08:00:00Z");
    await postsUsedThisMonth({ post: { count } }, before, before);
    expect(count).toHaveBeenCalledWith({
      where: { createdAt: { gte: new Date("2026-11-30T23:00:00Z"), lt: before }, paidWithCredit: false },
    });
  });
});

describe("display helpers", () => {
  it("usage label", () => {
    expect(usageLabel(usage("FREE", 3))).toBe("3 of 10 posts this month");
    expect(usageLabel(usage("MANAGER", 1))).toBe("1 post this month");
    expect(usageLabel(usage("MANAGER", 12))).toBe("12 posts this month");
  });

  it("USD prices are env placeholders", () => {
    expect(priceUsd(PLANS.CREATOR, {})).toBeNull();
    expect(priceUsd(PLANS.CREATOR, { PRICE_USD_CREATOR: "4" })).toBe(4);
    expect(priceUsd(PLANS.CREATOR, { PRICE_USD_CREATOR: "abc" })).toBeNull();
    expect(priceUsd(PLANS.FREE, {})).toBe(0);
  });
});
