import { describe, expect, it } from "vitest";
import {
  PlatformError,
  toPlatformError,
  videoMetaSchema,
  tiktokOptionsSchema,
  createPostSchema,
  createWorkspaceSchema,
  VIDEO_LIMITS,
  UPLOAD,
  completeMultipartSchema,
  planParts,
  videoPartsSignSchema,
  videoUploadCompleteSchema,
  signPartSchema,
  youtubeOptionsSchema,
  youtubeTagsLength,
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
  const requestId = "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b";
  const tiktok = (platformOptions: object, captionOverride?: string) => ({
    requestId,
    videoId: "v",
    sharedCaption: "hello",
    targets: [{ socialAccountId: "a", platform: "TIKTOK", platformOptions, captionOverride }],
  });

  it("needs at least one target and a request id", () => {
    expect(createPostSchema.safeParse({ requestId, videoId: "v", targets: [] }).success).toBe(false);
    expect(createPostSchema.safeParse({ ...tiktok({ privacyLevel: "SELF_ONLY", userConsented: true }), requestId: "x" }).success).toBe(false);
  });

  it("runs TikTok targets through tiktokOptionsSchema", () => {
    expect(createPostSchema.safeParse(tiktok({ privacyLevel: "SELF_ONLY", userConsented: true })).success).toBe(true);
    // No privacy chosen
    expect(createPostSchema.safeParse(tiktok({ userConsented: true })).success).toBe(false);
    // No consent
    expect(createPostSchema.safeParse(tiktok({ privacyLevel: "SELF_ONLY" })).success).toBe(false);
    // Branded content can't be private
    const r = createPostSchema.safeParse(tiktok({ privacyLevel: "SELF_ONLY", userConsented: true, commercialContent: true, brandedContent: true }));
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["targets", 0, "platformOptions", "privacyLevel"]);
  });

  it("holds TikTok captions to 2200 characters", () => {
    const ok = { privacyLevel: "SELF_ONLY", userConsented: true };
    expect(createPostSchema.safeParse(tiktok(ok, "x".repeat(2200))).success).toBe(true);
    expect(createPostSchema.safeParse(tiktok(ok, "x".repeat(2201))).success).toBe(false);
  });

  it("ignores a workspaceId in the body (the workspace comes from the session)", () => {
    const r = createPostSchema.safeParse({ ...tiktok({ privacyLevel: "SELF_ONLY", userConsented: true }), workspaceId: "ws_b" });
    expect(r.success && "workspaceId" in r.data).toBe(false);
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

describe("planParts", () => {
  const MB = 1024 * 1024;
  it("splits the largest video into 25 parts of 8 MB, the last holding the remainder", () => {
    const plan = planParts(VIDEO_LIMITS.maxSizeBytes);
    expect(plan.count).toBe(25);
    expect(plan.count).toBe(UPLOAD.maxPartsPerVideo);
    expect(plan.sizeOf(1)).toBe(8 * MB);
    expect(plan.sizeOf(25)).toBe(200 * MB - 24 * 8 * MB);
    expect(plan.range(25)).toEqual({ start: 24 * 8 * MB, end: 200 * MB });
  });
  it("handles an exact multiple and a tiny file", () => {
    const exact = planParts(16 * MB);
    expect(exact.count).toBe(2);
    expect(exact.sizeOf(2)).toBe(8 * MB);
    const tiny = planParts(1);
    expect(tiny.count).toBe(1);
    expect(tiny.range(1)).toEqual({ start: 0, end: 1 });
  });
  it("sizes add up to the file and ranges never overlap", () => {
    const size = 30 * MB + 12345;
    const plan = planParts(size);
    let total = 0;
    for (let n = 1; n <= plan.count; n++) {
      total += plan.sizeOf(n);
      if (n > 1) expect(plan.range(n).start).toBe(plan.range(n - 1).end);
    }
    expect(total).toBe(size);
  });
  it("rejects parts outside the plan and bad sizes", () => {
    expect(() => planParts(10).range(2)).toThrow(RangeError);
    expect(() => planParts(10).sizeOf(0)).toThrow(RangeError);
    expect(() => planParts(0)).toThrow(RangeError);
    expect(() => planParts(1.5)).toThrow(RangeError);
  });
});

describe("videoPartsSignSchema", () => {
  it("accepts a small batch of distinct part numbers", () => {
    expect(videoPartsSignSchema.safeParse({ partNumbers: [1, 2, 3] }).success).toBe(true);
  });
  it("rejects empty, oversized, duplicate and out-of-range batches", () => {
    expect(videoPartsSignSchema.safeParse({ partNumbers: [] }).success).toBe(false);
    expect(videoPartsSignSchema.safeParse({ partNumbers: [1, 2, 3, 4, 5, 6, 7] }).success).toBe(false);
    expect(videoPartsSignSchema.safeParse({ partNumbers: [2, 2] }).success).toBe(false);
    expect(videoPartsSignSchema.safeParse({ partNumbers: [0] }).success).toBe(false);
    expect(videoPartsSignSchema.safeParse({ partNumbers: [26] }).success).toBe(false);
    expect(videoPartsSignSchema.safeParse({ partNumbers: [1.5] }).success).toBe(false);
  });
  it("complete takes no input from the client", () => {
    expect(videoUploadCompleteSchema.safeParse({}).success).toBe(true);
    expect(videoUploadCompleteSchema.safeParse({ uploadId: "u", parts: [] }).success).toBe(false);
  });
});

describe("createWorkspaceSchema", () => {
  it("trims the name and accepts each purpose", () => {
    for (const purpose of ["OWN", "CLIENT", "TEAM"] as const) {
      expect(createWorkspaceSchema.parse({ name: "  Ada Creates  ", purpose })).toEqual({ name: "Ada Creates", purpose });
    }
  });

  it("rejects an empty or blank name", () => {
    expect(createWorkspaceSchema.safeParse({ name: "", purpose: "OWN" }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: "   ", purpose: "OWN" }).success).toBe(false);
  });

  it("rejects a name over 60 characters", () => {
    expect(createWorkspaceSchema.safeParse({ name: "x".repeat(60), purpose: "OWN" }).success).toBe(true);
    expect(createWorkspaceSchema.safeParse({ name: "x".repeat(61), purpose: "OWN" }).success).toBe(false);
  });

  it("rejects an unknown or missing purpose", () => {
    expect(createWorkspaceSchema.safeParse({ name: "Ada", purpose: "PERSONAL" }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: "Ada" }).success).toBe(false);
  });
});

describe("thumbnails", () => {
  it("isJpeg checks the bytes, not the name or type", async () => {
    const { isJpeg } = await import("../limits");
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false); // PNG
    expect(isJpeg(new Uint8Array([0xff, 0xd8]))).toBe(false);
  });

  it("keys live under the workspace prefix", async () => {
    const { thumbnailKey } = await import("../server/object-storage");
    expect(thumbnailKey("ws1", "v1")).toBe("ws/ws1/thumbs/v1.jpg");
  });
});

describe("error codes for failures outside the platform", () => {
  it("toPlatformError names an unexpected error without keeping its message", async () => {
    const { toPlatformError } = await import("../errors");
    const e = toPlatformError(new TypeError("Failed to parse URL from https://x.example/v?X-Amz-Signature=SECRET"));
    expect(e).toMatchObject({ type: "UNKNOWN", platformCode: "unexpected_TypeError", platformMessage: undefined });
    const sys = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    expect(toPlatformError(sys).platformCode).toBe("unexpected_Error_ECONNRESET");
    expect(toPlatformError("a string").platformCode).toBe("unexpected_string");
  });

  it("getAdapter throws a PlatformError with adapter_not_configured", async () => {
    const { getAdapter } = await import("../adapter");
    const { PlatformError } = await import("../errors");
    let thrown: unknown;
    try {
      getAdapter({}, "TIKTOK");
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PlatformError);
    expect(thrown).toMatchObject({ type: "UNKNOWN", platformCode: "adapter_not_configured" });
  });
});

describe("YouTube tags and category", () => {
  const ok = { privacyStatus: "private", madeForKids: false };
  it("are optional", () => {
    expect(youtubeOptionsSchema.safeParse(ok).success).toBe(true);
  });
  it("accepts tags and a known category", () => {
    const r = youtubeOptionsSchema.safeParse({ ...ok, tags: [" jollof ", "street food"], categoryId: "26" });
    expect(r.success && r.data).toMatchObject({ tags: ["jollof", "street food"], categoryId: "26" });
  });
  it("counts tags YouTube's way and refuses more than 500 characters", () => {
    expect(youtubeTagsLength(["ab", "c d"])).toBe(2 + 1 + 3 + 2);
    const tags = Array.from({ length: 50 }, (_, i) => `tag${String(i).padStart(6, "0")}`); // 9 chars + comma each
    expect(youtubeTagsLength(tags)).toBe(50 * 9 + 49);
    expect(youtubeOptionsSchema.safeParse({ ...ok, tags }).success).toBe(true);
    expect(youtubeOptionsSchema.safeParse({ ...ok, tags: [...tags, "one more"] }).success).toBe(false);
  });
  it("refuses unknown categories and tags with < > or commas", () => {
    expect(youtubeOptionsSchema.safeParse({ ...ok, categoryId: "99" }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...ok, tags: ["a,b"] }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...ok, tags: ["<b>"] }).success).toBe(false);
  });
});
