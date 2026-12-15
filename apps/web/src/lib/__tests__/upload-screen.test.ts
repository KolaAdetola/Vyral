import { describe, expect, it, vi } from "vitest";
import { frameTime, thumbSize } from "../thumbnail-capture";
import { keepScreenAwake, type WakeLockEnv } from "../wake-lock";

describe("thumbnail size and frame", () => {
  it("scales the long side down to 640, never up", () => {
    expect(thumbSize(1080, 1920)).toEqual({ width: 360, height: 640 });
    expect(thumbSize(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(thumbSize(320, 480)).toEqual({ width: 320, height: 480 });
    expect(thumbSize(0, 0)).toBeNull();
  });

  it("grabs the frame 1 s in, or 10% into a very short video", () => {
    expect(frameTime(30)).toBe(1);
    expect(frameTime(5)).toBe(0.5);
    expect(frameTime(NaN)).toBe(0);
    expect(frameTime(Infinity)).toBe(0);
  });
});

function fakeEnv(opts: { supported?: boolean; deny?: boolean } = {}) {
  const listeners = new Set<() => void>();
  const sentinels: { released: boolean; onRelease?: () => void }[] = [];
  const doc = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: vi.fn((_: string, l: () => void) => listeners.add(l)),
    removeEventListener: vi.fn((_: string, l: () => void) => listeners.delete(l)),
  };
  const request = vi.fn(async () => {
    if (opts.deny) throw new Error("NotAllowedError");
    const s = { released: false, onRelease: undefined as undefined | (() => void) };
    sentinels.push(s);
    return {
      release: async () => {
        s.released = true;
        s.onRelease?.();
      },
      addEventListener: (_: "release", l: () => void) => {
        s.onRelease = l;
      },
    };
  });
  const env = { nav: opts.supported === false ? {} : { wakeLock: { request } }, doc } as unknown as WakeLockEnv;
  /** The browser hides the tab: it releases the lock itself. */
  const hide = () => {
    doc.visibilityState = "hidden";
    sentinels.at(-1)?.onRelease?.();
    sentinels.at(-1)!.released = true;
    listeners.forEach((l) => l());
  };
  const show = () => {
    doc.visibilityState = "visible";
    listeners.forEach((l) => l());
  };
  return { env, request, sentinels, listeners, hide, show };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("keepScreenAwake", () => {
  it("takes the lock, and releases it when the upload ends", async () => {
    const f = fakeEnv();
    const stop = keepScreenAwake(f.env);
    await tick();
    expect(f.request).toHaveBeenCalledWith("screen");
    stop();
    await tick();
    expect(f.sentinels[0]!.released).toBe(true);
    expect(f.listeners.size).toBe(0);
  });

  it("takes it again when the tab comes back after being hidden", async () => {
    const f = fakeEnv();
    const stop = keepScreenAwake(f.env);
    await tick();
    f.hide();
    await tick();
    expect(f.request).toHaveBeenCalledTimes(1); // not while hidden
    f.show();
    await tick();
    expect(f.request).toHaveBeenCalledTimes(2);
    stop();
  });

  it("does nothing where the browser has no wake lock, or says no", async () => {
    expect(() => keepScreenAwake(fakeEnv({ supported: false }).env)()).not.toThrow();
    const denied = fakeEnv({ deny: true });
    const stop = keepScreenAwake(denied.env);
    await tick();
    expect(() => stop()).not.toThrow();
    expect(keepScreenAwake(null)).toBeTypeOf("function");
  });

  it("a lock granted after the upload already ended is released straight away", async () => {
    const f = fakeEnv();
    const stop = keepScreenAwake(f.env);
    stop(); // before the request resolves
    await tick();
    expect(f.sentinels[0]!.released).toBe(true);
  });
});
