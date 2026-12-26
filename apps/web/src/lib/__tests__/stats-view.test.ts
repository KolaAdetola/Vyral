import { describe, expect, it } from "vitest";
import {
  REMOVE_CONFIRM,
  TIKTOK_DELETED_NOTE,
  checkedLine,
  deltaToday,
  fmtCount,
  fmtWhen,
  isCounted,
  lastChecked,
  livePlatforms,
  noStatsReason,
  parseFilter,
  postCategory,
  postTitle,
  sparkPoints,
  statsPostStatus,
  statsTotals,
  type Snapshot,
} from "../stats-view";

const NOW = new Date("2026-12-15T12:00:00Z");
const h = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);
const snap = (hoursAgo: number, views: number): Snapshot => ({ fetchedAt: h(hoursAgo), views, likes: 0, comments: 0, shares: 0 });

describe("posts list", () => {
  it("files each post under Failed, In progress or Published", () => {
    expect(postCategory(["PUBLISHED", "FAILED"])).toBe("failed");
    expect(postCategory(["PUBLISHED", "POSTING"])).toBe("progress");
    expect(postCategory(["QUEUED"])).toBe("progress");
    expect(postCategory(["PUBLISHED", "PUBLISHED"])).toBe("published");
    expect(parseFilter("failed")).toBe("failed");
    expect(parseFilter("nonsense")).toBe("all");
    expect(parseFilter(["failed"])).toBe("all");
  });

  it("names a post by its title, else the first line of its caption", () => {
    expect(postTitle(" Jollof test ", "x")).toBe("Jollof test");
    expect(postTitle("", "First line\nsecond")).toBe("First line");
    expect(postTitle(null, "  ")).toBe("Untitled post");
    expect(postTitle(undefined, "x".repeat(90))).toHaveLength(81);
  });

  it("formats counts and times like the design", () => {
    expect([950, 1234, 12345, 1_250_000].map(fmtCount)).toEqual(["950", "1.2K", "12K", "1.3M"]);
    expect(fmtWhen(new Date(NOW.getTime() - 20_000), NOW)).toBe("Just now");
    expect(fmtWhen(h(0.5), NOW)).toBe("30 min ago");
    expect(fmtWhen(h(5), NOW)).toBe("5 h ago");
    expect(fmtWhen(h(48), NOW)).toBe("13 Dec");
    expect(fmtWhen(new Date("2025-03-02T10:00:00Z"), NOW)).toBe("2 Mar 2025");
  });
});

describe("stats", () => {
  it("draws a sparkline in a 120 x 36 box", () => {
    expect(sparkPoints([])).toBe("");
    expect(sparkPoints([5])).toBe("0,18 120,18");
    expect(sparkPoints([0, 10])).toBe("0,34 120,2");
    expect(sparkPoints([3, 3, 3])).toBe("0,34 60,34 120,34");
  });

  it("+N today: growth since the last snapshot at least a day old", () => {
    const series = [snap(70, 100), snap(30, 400), snap(2, 900)];
    expect(deltaToday(series, "views", h(72), NOW)).toBe(500);
    // A post younger than a day: everything is today.
    expect(deltaToday([snap(5, 60), snap(1, 90)], "views", h(6), NOW)).toBe(90);
    // Older post but no snapshot from before today to compare with.
    expect(deltaToday([snap(2, 90)], "views", h(72), NOW)).toBeNull();
    expect(deltaToday([], "views", h(72), NOW)).toBeNull();
  });

  it("explains why an account has no numbers", () => {
    expect(noStatsReason("TIKTOK", "v_pub_file~1", h(5), NOW)).toMatch(/only shares numbers for public videos/);
    expect(noStatsReason("YOUTUBE", "vid", h(0.2), NOW)).toBe("Numbers appear about an hour after a post goes live.");
    expect(noStatsReason("YOUTUBE", "vid", h(3), NOW)).toMatch(/checks again soon/);
  });
});

describe("Stats post picker, removal and last checked", () => {
  const NOW = new Date("2026-12-27T12:00:00Z");
  const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
  const snap = (at: Date, views: number) => ({ fetchedAt: at, views, likes: 1, comments: 0, shares: 0 });

  it("says when Vywal last checked, inside a sentence", () => {
    expect(checkedLine(null, NOW)).toBe("Not checked yet. Platforms can lag up to 48 hours.");
    expect(checkedLine(ago(0), NOW)).toBe("Last checked just now. Platforms can lag up to 48 hours.");
    expect(checkedLine(ago(2), NOW)).toBe("Last checked 2 min ago. Platforms can lag up to 48 hours.");
    expect(checkedLine(new Date("2026-12-14T09:00:00Z"), NOW)).toBe("Last checked on 14 Dec. Platforms can lag up to 48 hours.");
  });

  it("last checked is the newest check of any account, falling back to its newest snapshot", () => {
    expect(lastChecked([])).toBeNull();
    expect(lastChecked([{ statsCheckedAt: null, metrics: [snap(ago(30), 5)] }, { statsCheckedAt: ago(2), metrics: [] }])).toEqual(ago(2));
    expect(lastChecked([{ statsCheckedAt: null, metrics: [snap(ago(90), 1), snap(ago(30), 5)] }])).toEqual(ago(30));
  });

  it("totals leave out a video removed on its platform", () => {
    const yt = { removedOnPlatformAt: ago(5), metrics: [snap(ago(60), 1000)] };
    const tt = { removedOnPlatformAt: null, metrics: [snap(ago(60), 40), snap(ago(5), 50)] };
    expect(statsTotals([yt, tt])).toEqual({ views: 50, likes: 1, comments: 0, shares: 0 });
    expect(statsTotals([yt])).toBeNull();
    expect(isCounted(yt)).toBe(false);
  });

  const target = (platform: "YOUTUBE" | "TIKTOK", status = "PUBLISHED", removedOnPlatformAt: Date | null = null) => ({
    platform,
    status,
    removedOnPlatformAt,
  });

  it("lists each live platform once, YouTube first", () => {
    const p = { archivedAt: null, targets: [target("TIKTOK"), target("YOUTUBE"), target("YOUTUBE"), target("TIKTOK", "FAILED")] };
    expect(livePlatforms(p)).toEqual(["YOUTUBE", "TIKTOK"]);
  });

  it("names where a post stands", () => {
    expect(statsPostStatus({ archivedAt: null, targets: [target("YOUTUBE"), target("TIKTOK")] })).toEqual({ label: "Published", tone: "ok" });
    expect(statsPostStatus({ archivedAt: null, targets: [target("YOUTUBE"), target("TIKTOK", "FAILED")] }).label).toBe("Partly published");
    expect(statsPostStatus({ archivedAt: null, targets: [target("YOUTUBE", "PUBLISHED", ago(5))] })).toEqual({ label: "Removed on YouTube", tone: "muted" });
    // Still live somewhere: not "removed".
    expect(statsPostStatus({ archivedAt: null, targets: [target("YOUTUBE", "PUBLISHED", ago(5)), target("TIKTOK")] }).label).toBe("Published");
    expect(statsPostStatus({ archivedAt: ago(1), targets: [target("YOUTUBE")] })).toEqual({ label: "Removed from Vywal", tone: "muted" });
  });

  it("uses the exact confirm wording", () => {
    expect(REMOVE_CONFIRM).toBe("This removes the post from Vywal only. The video stays on YouTube or TikTok until you delete it there.");
    expect(TIKTOK_DELETED_NOTE).toBe("TikTok doesn't tell Vywal when a video is deleted. Use Remove to tidy this list.");
  });
});
