/**
 * Keep the phone's screen on while a video uploads (PHASES.md step 4): a screen that locks halfway
 * through can stop the upload on many phones. Uses the Screen Wake Lock API where the browser has
 * it, and does nothing where it doesn't. The browser drops the lock when the tab is hidden, so it's
 * taken again when the tab comes back.
 */

interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
}

export interface WakeLockEnv {
  nav: { wakeLock?: { request(type: "screen"): Promise<Sentinel> } };
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
}

const browserEnv = (): WakeLockEnv | null =>
  typeof navigator === "undefined" || typeof document === "undefined"
    ? null
    : { nav: navigator as unknown as WakeLockEnv["nav"], doc: document };

/** Returns a function that lets the screen sleep again. */
export function keepScreenAwake(env: WakeLockEnv | null = browserEnv()): () => void {
  const api = env?.nav.wakeLock;
  if (!env || !api) return () => {};
  const { doc } = env;
  let sentinel: Sentinel | null = null;
  let active = true;

  async function acquire() {
    if (!active || sentinel || doc.visibilityState !== "visible") return;
    try {
      const s = await api!.request("screen");
      if (!active) {
        await s.release().catch(() => {});
        return;
      }
      sentinel = s;
      s.addEventListener("release", () => {
        if (sentinel === s) sentinel = null;
      });
    } catch {
      // Battery saver or the browser said no: uploading still works, the screen may just sleep.
    }
  }

  const onVisibility = () => void acquire();
  doc.addEventListener("visibilitychange", onVisibility);
  void acquire();

  return () => {
    active = false;
    doc.removeEventListener("visibilitychange", onVisibility);
    const s = sentinel;
    sentinel = null;
    void s?.release().catch(() => {});
  };
}
