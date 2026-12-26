import { describe, expect, it, vi } from "vitest";
import { PLANS } from "@vywal/shared";

vi.mock("@vywal/db", () => ({ prisma: {}, workspaceDb: vi.fn() }));

const { fmtNaira, fmtResetDay, planFeatures, postsLeftView, usageView } = await import("../billing");

const NOW = new Date("2026-12-15T12:00:00Z");

describe("usageView", () => {
  it("shows usage against the Free limit, with the reset at the start of next month in Lagos", () => {
    const u = usageView({ plan: "FREE", creditBalance: 0, used: 3 }, NOW, false);
    expect(u).toMatchObject({ used: 3, limit: 10, label: "3 of 10 posts this month", fraction: 0.3, billingEnabled: false });
    expect(u.resetsAt.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(fmtResetDay(u.resetsAt)).toBe("1 Jan");
  });

  it("caps the bar at full when over the limit (possible while billing is off)", () => {
    expect(usageView({ plan: "FREE", creditBalance: 0, used: 25 }, NOW, false).fraction).toBe(1);
  });

  it("unlimited plans have no limit and an empty bar", () => {
    expect(usageView({ plan: "MANAGER", creditBalance: 2, used: 40 }, NOW, true)).toMatchObject({
      limit: null,
      fraction: 0,
      label: "40 posts this month",
      creditBalance: 2,
    });
  });
});

describe("plan cards", () => {
  it("are written from PLANS", () => {
    expect(planFeatures(PLANS.FREE)).toEqual([
      "10 posts a month",
      "2 connected accounts",
      "1 workspace",
      "Just you",
      "Latest stats",
    ]);
    expect(planFeatures(PLANS.MANAGER)).toEqual([
      "Unlimited posts",
      "25 connected accounts",
      "10 workspaces",
      "5 team members",
      "Stats history",
    ]);
  });

  it("formats naira", () => {
    expect(fmtNaira(14000)).toBe("₦14,000");
    expect(fmtNaira(0)).toBe("₦0");
  });
});

describe("posts-left card", () => {
  const view = (plan: string, used: number, billing: boolean, creditBalance = 0) =>
    postsLeftView(usageView({ plan, creditBalance, used }, NOW, billing));

  it("takes the limit from the plan config, not a fixed number", () => {
    const free = view("FREE", 6, false);
    expect(free).toMatchObject({ headline: "4 posts left", suffix: "this month", left: 4, getMore: false });
    expect(free.meter).toEqual({ used: 6, limit: PLANS.FREE.postsPerMonth });
    expect(free.line).toBe(`6 of ${PLANS.FREE.postsPerMonth} free posts used. Resets on 1 Jan.`);

    const creator = view("CREATOR", 6, true);
    expect(creator.left).toBe(PLANS.CREATOR.postsPerMonth! - 6);
    expect(creator.line).toBe(`6 of ${PLANS.CREATOR.postsPerMonth} posts used. Resets on 1 Jan.`);
  });

  it("says 1 post, not 1 posts", () => {
    expect(view("FREE", 9, false).headline).toBe("1 post left");
  });

  it("at 0 left with billing off, says posting stays open and offers no upgrade", () => {
    for (const used of [10, 18]) {
      const v = view("FREE", used, false);
      expect(v).toMatchObject({ headline: "All 10 free posts used", suffix: "", left: 0, getMore: false });
      expect(v.line).toBe("Posting stays open during the beta. The count resets on 1 Jan.");
      expect(v.meter).toEqual({ used: 10, limit: 10 });
    }
  });

  it("at 0 left with billing on, says no posts left and links to more", () => {
    const v = view("FREE", 10, true);
    expect(v).toMatchObject({ headline: "No posts left", suffix: "this month", left: 0, getMore: true });
    expect(v.line).toBe("10 of 10 free posts used. Resets on 1 Jan.");
    expect(view("FREE", 12, true, 3).line).toBe("10 of 10 free posts used. Resets on 1 Jan. You have 3 credits.");
  });

  it("unlimited plans show the count and no bar", () => {
    expect(view("MANAGER", 40, true)).toMatchObject({ headline: "40 posts", meter: null, left: null, getMore: false });
  });
});
