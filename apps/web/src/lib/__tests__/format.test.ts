import { describe, expect, it } from "vitest";
import { fmtDate, fmtDuration, fmtSize } from "../format";

describe("display formatters", () => {
  it("formats durations as m:ss", () => {
    expect(fmtDuration(0)).toBe("0:00");
    expect(fmtDuration(52)).toBe("0:52");
    expect(fmtDuration(61)).toBe("1:01");
    expect(fmtDuration(59.6)).toBe("1:00");
  });

  it("formats sizes in MB with one decimal", () => {
    expect(fmtSize(200 * 1024 * 1024)).toBe("200.0 MB");
    expect(fmtSize(32_100_000)).toBe("30.6 MB");
  });

  it("formats dates as day and short month", () => {
    expect(fmtDate(new Date(2026, 11, 14))).toBe("14 Dec");
  });
});
