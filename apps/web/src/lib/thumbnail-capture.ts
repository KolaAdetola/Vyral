/**
 * Grab one frame of the chosen video in the browser, as a small JPEG, while the upload runs
 * (PHASES.md step 4). Nothing is uploaded from here; the component sends it to
 * /api/videos/:id/thumbnail. Any failure gives null: a missing thumbnail never blocks an upload.
 */
import { THUMBNAIL } from "@vywal/shared";

/** Scale so the long side is at most `max`, never up. Null for a video with no size. */
export function thumbSize(width: number, height: number, max: number = THUMBNAIL.maxHeight) {
  if (!(width > 0) || !(height > 0)) return null;
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** One second in, or 10% of a shorter video, so it isn't the black first frame. */
export function frameTime(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.min(THUMBNAIL.atSec, durationSec * 0.1);
}

function once(target: EventTarget, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      target.removeEventListener(event, done);
      reject(new Error(`${event} timed out`));
    }, timeoutMs);
    function done() {
      clearTimeout(timer);
      resolve();
    }
    target.addEventListener(event, done, { once: true });
  });
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, THUMBNAIL.mimeType, quality));
}

export async function captureThumbnail(file: File, timeoutMs = 8000): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const loaded = once(video, "loadeddata", timeoutMs);
    video.src = url;
    await loaded;

    const seeked = once(video, "seeked", timeoutMs);
    video.currentTime = frameTime(video.duration);
    await seeked;

    const size = thumbSize(video.videoWidth, video.videoHeight);
    if (!size) return null;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, size.width, size.height);

    let blob = await toJpeg(canvas, THUMBNAIL.quality);
    if (blob && blob.size > THUMBNAIL.maxBytes) blob = await toJpeg(canvas, 0.6);
    return blob && blob.size <= THUMBNAIL.maxBytes ? blob : null;
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Send the captured frame. Best effort: the upload carries on whatever happens here. */
export async function sendThumbnail(videoId: string, blob: Blob): Promise<boolean> {
  try {
    const res = await fetch(`/api/videos/${videoId}/thumbnail`, {
      method: "POST",
      headers: { "Content-Type": THUMBNAIL.mimeType },
      body: blob,
    });
    return res.ok;
  } catch {
    return false;
  }
}
