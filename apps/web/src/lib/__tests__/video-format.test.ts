import { describe, expect, it } from "vitest";
import { orientation, resolutionLabel, youtubeFormat } from "../video-format";

describe("YouTube Shorts badge", () => {
  it("vertical or square and 3 minutes or less is a Short", () => {
    expect(youtubeFormat({ width: 1080, height: 1920, durationSec: 42 })).toBe("short");
    expect(youtubeFormat({ width: 1080, height: 1080, durationSec: 180 })).toBe("short");
  });
  it("landscape, or longer than 3 minutes, is a regular video", () => {
    expect(youtubeFormat({ width: 1920, height: 1080, durationSec: 30 })).toBe("regular");
    expect(youtubeFormat({ width: 1080, height: 1920, durationSec: 181 })).toBe("regular");
  });
  it("says nothing until the video's size is known", () => {
    expect(youtubeFormat({ durationSec: 30 })).toBeNull();
    expect(youtubeFormat({ width: 0, height: 0, durationSec: 30 })).toBeNull();
  });
  it("labels resolution and orientation", () => {
    expect(resolutionLabel({ width: 1080, height: 1920 })).toBe("1080 × 1920");
    expect(resolutionLabel({})).toBeNull();
    expect(orientation({ width: 1080, height: 1920 })).toBe("vertical");
    expect(orientation({ width: 720, height: 720 })).toBe("square");
    expect(orientation({ width: 1920, height: 1080 })).toBe("landscape");
  });
});
