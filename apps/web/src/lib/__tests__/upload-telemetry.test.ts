import { describe, expect, it, vi } from "vitest";

const span = { setStatus: vi.fn(), end: vi.fn() };
const startInactiveSpan = vi.fn<(opts: unknown) => typeof span>(() => span);
vi.mock("@sentry/nextjs", () => ({ startInactiveSpan }));

const { UPLOAD_SPAN, reportUpload, uploadAttributes } = await import("../upload-telemetry");

const MB = 1024 * 1024;

describe("uploadAttributes", () => {
  it("speed in megabits per second, from the bytes sent in this attempt", () => {
    // 20 MB in 40 s = 4 Mbps.
    expect(
      uploadAttributes({ outcome: "ok", sizeBytes: 30 * MB, bytesSent: 20 * MB, resumed: true, startedAt: 0, endedAt: 40_000, connection: "4g" }),
    ).toEqual({ outcome: "ok", size_mb: 30, sent_mb: 20, seconds: 40, mbps: 4, resumed: true, connection: "4g" });
  });

  it("never divides by zero and marks an unknown connection", () => {
    const a = uploadAttributes({ outcome: "failed", sizeBytes: MB, bytesSent: 0, resumed: false, startedAt: 5, endedAt: 5 });
    expect(a).toMatchObject({ mbps: 0, connection: "unknown", outcome: "failed" });
  });
});

describe("reportUpload", () => {
  it("sends one span per attempt, with an error status when it didn't finish, and no names or ids", () => {
    reportUpload({ outcome: "offline", sizeBytes: 10 * MB, bytesSent: 4 * MB, resumed: false, startedAt: 1_000, endedAt: 9_000 });
    expect(startInactiveSpan).toHaveBeenCalledWith(expect.objectContaining({ name: UPLOAD_SPAN, startTime: 1, forceTransaction: true }));
    expect(span.setStatus).toHaveBeenCalledWith({ code: 2, message: "offline" });
    expect(span.end).toHaveBeenCalledWith(9);
    expect(Object.keys((startInactiveSpan.mock.calls[0]![0] as { attributes: object }).attributes)).toEqual([
      "outcome",
      "size_mb",
      "sent_mb",
      "seconds",
      "mbps",
      "resumed",
      "connection",
    ]);
  });

  it("never throws into the upload", () => {
    startInactiveSpan.mockImplementationOnce(() => {
      throw new Error("sentry broke");
    });
    expect(() => reportUpload({ outcome: "ok", sizeBytes: 1, bytesSent: 1, resumed: false, startedAt: 0, endedAt: 1 })).not.toThrow();
  });
});
