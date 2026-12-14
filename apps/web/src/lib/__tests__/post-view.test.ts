import { describe, expect, it } from "vitest";
import { failureCopy, platformName, postSummary, progressSteps, statusTag, type TargetState } from "../post-view";

const t = (over: Partial<TargetState>): TargetState => ({ status: "QUEUED", platformStatus: null, errorType: null, attempts: 0, ...over });

describe("post status wording", () => {
  it("tags each state, with the TikTok stage while posting", () => {
    expect(statusTag(t({}))).toEqual({ label: "Queued", tone: "neutral" });
    expect(statusTag(t({ attempts: 1 }))).toEqual({ label: "Waiting to retry", tone: "neutral" });
    expect(statusTag(t({ status: "POSTING", platformStatus: "UPLOADING" })).label).toBe("Uploading");
    expect(statusTag(t({ status: "POSTING", platformStatus: "PROCESSING" })).label).toBe("Processing");
    expect(statusTag(t({ status: "POSTING" })).label).toBe("Posting");
    expect(statusTag(t({ status: "PUBLISHED" }))).toEqual({ label: "Published", tone: "ok" });
    expect(statusTag(t({ status: "FAILED" }))).toEqual({ label: "Failed", tone: "err" });
  });

  it("walks the progress row Queued → Posting → Published", () => {
    expect(progressSteps(t({})).map((s) => s.state)).toEqual(["current", "waiting", "waiting"]);
    const posting = progressSteps(t({ status: "POSTING", platformStatus: "PROCESSING" }));
    expect(posting.map((s) => s.state)).toEqual(["done", "current", "waiting"]);
    expect(posting[1]!.detail).toBe("TikTok is processing");
    expect(progressSteps(t({ status: "PUBLISHED" })).map((s) => [s.label, s.state])).toEqual([
      ["Queued", "done"],
      ["Posting", "done"],
      ["Published", "done"],
    ]);
  });

  it("ends the progress row in Failed when the post failed", () => {
    const failed = progressSteps(t({ status: "FAILED" }));
    expect(failed[2]).toEqual({ label: "Failed", detail: "Stopped", state: "failed" });
  });

  it("says what to do for every normalized error type, and offers Reconnect only for expired access", () => {
    for (const type of ["AUTH_EXPIRED", "RATE_LIMITED", "PLATFORM_DOWN", "INVALID_MEDIA", "UNKNOWN", null]) {
      const copy = failureCopy(type);
      expect(copy.title).toMatch(/^Couldn't post/);
      expect(copy.todo.length).toBeGreaterThan(10);
      expect(copy.reconnect).toBe(type === "AUTH_EXPIRED");
    }
  });

  it("summarises the post across its targets", () => {
    expect(postSummary([t({ status: "PUBLISHED" })])).toEqual({ text: "Published to 1 of 1", tone: "ok" });
    expect(postSummary([t({ status: "FAILED" }), t({ status: "PUBLISHED" })])).toEqual({ text: "Failed on 1 of 2", tone: "err" });
    expect(postSummary([t({ status: "POSTING" })]).text).toBe("Posting now…");
  });
});

describe("post status wording per platform", () => {
  it("names the platform in progress and failure copy", () => {
    expect(progressSteps(t({ status: "POSTING", platformStatus: "PROCESSING" }), "YOUTUBE")[1]!.detail).toBe("YouTube is processing");
    expect(failureCopy("AUTH_EXPIRED", "YOUTUBE").title).toBe("Couldn't post: YouTube access expired");
    expect(failureCopy("PLATFORM_DOWN", "YOUTUBE").todo).toContain("YouTube's side");
    expect(failureCopy(null, "YOUTUBE").title).toBe("Couldn't post to YouTube");
    expect(failureCopy("RATE_LIMITED").title).toContain("TikTok");
    expect(platformName("INSTAGRAM")).toBe("Instagram");
  });
});
