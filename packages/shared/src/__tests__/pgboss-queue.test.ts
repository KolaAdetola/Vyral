import { describe, expect, it } from "vitest";
import { VIDEO_LIMITS } from "../limits";
import { PUBLISH_JOB_OPTIONS } from "../queue";
import { spikePublishSchema, spikeUploadSchema } from "../schemas";
import { PgBossQueue, toPgBossOptions } from "../server/pgboss-queue";

describe("toPgBossOptions", () => {
  it("maps the publish policy and the idempotency key", () => {
    expect(toPgBossOptions({ ...PUBLISH_JOB_OPTIONS, singletonKey: "idem_1" })).toEqual({
      singletonKey: "idem_1",
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
    });
  });

  it("leaves unset options out", () => {
    expect(toPgBossOptions()).toEqual({});
  });
});

describe("PgBossQueue", () => {
  it("refuses the transaction pooler", () => {
    expect(() => new PgBossQueue("postgresql://u:p@host:6543/postgres?pgbouncer=true")).toThrow(
      /DIRECT_URL/,
    );
  });
});

describe("spike schemas", () => {
  const upload = {
    workspaceId: "ws",
    fileName: "clip.mp4",
    mimeType: "video/mp4",
    sizeBytes: 1_000_000,
    durationSec: 30,
  };
  it("rejects videos over 60s or the size cap, and other types", () => {
    expect(spikeUploadSchema.safeParse(upload).success).toBe(true);
    expect(spikeUploadSchema.safeParse({ ...upload, durationSec: 61 }).success).toBe(false);
    expect(
      spikeUploadSchema.safeParse({ ...upload, sizeBytes: VIDEO_LIMITS.maxSizeBytes + 1 }).success,
    ).toBe(false);
    expect(spikeUploadSchema.safeParse({ ...upload, mimeType: "video/webm" }).success).toBe(false);
  });
  it("requires a title", () => {
    const ok = { workspaceId: "ws", videoId: "v", socialAccountId: "a", uploadId: "u", etag: "\"e\"", title: "Hi", madeForKids: false };
    expect(spikePublishSchema.safeParse(ok).success).toBe(true);
    expect(spikePublishSchema.safeParse({ ...ok, title: "  " }).success).toBe(false);
    // YouTube's made-for-kids answer is required: no default.
    const { madeForKids: _omit, ...unanswered } = ok;
    expect(spikePublishSchema.safeParse(unanswered).success).toBe(false);
  });
});
