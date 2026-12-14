import { describe, expect, it } from "vitest";
import {
  PlatformError,
  toPlatformError,
  videoMetaSchema,
  tiktokOptionsSchema,
  createPostSchema,
  VIDEO_LIMITS,
  UPLOAD,
  completeMultipartSchema,
  signPartSchema,
} from "../index";

describe("PlatformError", () => {
  it("retries transient errors and fails fast on auth and media", () => {
    expect(new PlatformError("RATE_LIMITED", "slow down").retryable).toBe(true);
    expect(new PlatformError("PLATFORM_DOWN", "down").retryable).toBe(true);
    expect(new PlatformError("AUTH_EXPIRED", "reconnect").retryable).toBe(false);
    expect(new PlatformError("INVALID_MEDIA", "bad file").retryable).toBe(false);
  });

  it("wraps unknown errors without leaking their message", () => {
    const e = toPlatformError(new Error("token=abc123"));
    expect(e.type).toBe("UNKNOWN");
    expect(e.message).not.toContain("abc123");
  });
});

describe("video limits", () => {
  const ok = { mimeType: "video/mp4", sizeBytes: 1_000_000, durationSec: 30 };
  it("accepts a valid video", () => {
    expect(videoMetaSchema.safeParse(ok).success).toBe(true);
  });
  it("rejects over 60s, over the size cap, and other formats", () => {
    expect(videoMetaSchema.safeParse({ ...ok, durationSec: 61 }).success).toBe(false);
    expect(
      videoMetaSchema.safeParse({ ...ok, sizeBytes: VIDEO_LIMITS.maxSizeBytes + 1 }).success,
    ).toBe(false);
    expect(videoMetaSchema.safeParse({ ...ok, mimeType: "video/webm" }).success).toBe(false);
  });
});

describe("TikTok publish options (Content Sharing Guidelines)", () => {
  const base = { privacyLevel: "SELF_ONLY", userConsented: true as const };
  it("defaults comment, duet, stitch and commercial content to off", () => {
    const r = tiktokOptionsSchema.parse(base);
    expect(r).toMatchObject({
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialContent: false,
    });
  });
  it("requires the user to pick a privacy level (no default)", () => {
    expect(tiktokOptionsSchema.safeParse({ userConsented: true }).success).toBe(false);
  });
  it("requires music usage consent", () => {
    expect(tiktokOptionsSchema.safeParse({ privacyLevel: "SELF_ONLY" }).success).toBe(false);
  });
  it("needs a brand box ticked when commercial content is on", () => {
    expect(tiktokOptionsSchema.safeParse({ ...base, commercialContent: true }).success).toBe(false);
    expect(
      tiktokOptionsSchema.safeParse({ ...base, commercialContent: true, yourBrand: true }).success,
    ).toBe(true);
  });
  it("blocks private branded content", () => {
    const r = tiktokOptionsSchema.safeParse({
      ...base,
      commercialContent: true,
      brandedContent: true,
    });
    expect(r.success).toBe(false);
  });
});

describe("createPostSchema", () => {
  it("needs at least one target", () => {
    const r = createPostSchema.safeParse({ workspaceId: "w", videoId: "v", targets: [] });
    expect(r.success).toBe(false);
  });
});

describe("resumable upload", () => {
  it("uses parts of at least 5 MiB, as R2 requires", () => {
    expect(UPLOAD.partSizeBytes).toBeGreaterThanOrEqual(5 * 1024 * 1024);
  });
  it("fits the largest allowed video within the part limit", () => {
    expect(Math.ceil(VIDEO_LIMITS.maxSizeBytes / UPLOAD.partSizeBytes)).toBeLessThan(UPLOAD.maxParts);
  });
  it("validates part signing and completion requests", () => {
    const base = { workspaceId: "w", videoId: "v", uploadId: "u" };
    expect(signPartSchema.safeParse({ ...base, partNumber: 1 }).success).toBe(true);
    expect(signPartSchema.safeParse({ ...base, partNumber: 0 }).success).toBe(false);
    expect(completeMultipartSchema.safeParse({ ...base, parts: [] }).success).toBe(false);
    expect(
      completeMultipartSchema.safeParse({ ...base, parts: [{ partNumber: 1, etag: "abc" }] }).success,
    ).toBe(true);
  });
});
