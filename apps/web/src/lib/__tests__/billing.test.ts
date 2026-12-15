import { describe, expect, it, vi } from "vitest";
import { PLANS } from "@vywal/shared";

vi.mock("@vywal/db", () => ({ prisma: {}, workspaceDb: vi.fn() }));

const { fmtNaira, fmtResetDay, planFeatures, usageView } = await import("../billing");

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
