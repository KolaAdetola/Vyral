/**
 * What kind of YouTube video a file will be, read from the picked video's own size and length in
 * the browser (nothing about it is stored). Display only: it doesn't change what's sent to YouTube,
 * which decides for itself.
 */

/** YouTube treats vertical or square videos up to 3 minutes as Shorts. */
export const SHORTS_MAX_SEC = 180;

export interface VideoShape {
  width: number;
  height: number;
  durationSec: number;
}

export type YouTubeFormat = "short" | "regular";

/** "short" for a vertical or square video of 3 minutes or less, else "regular"; null until the size is known. */
export function youtubeFormat(v: Partial<VideoShape>): YouTubeFormat | null {
  if (!v.width || !v.height || v.durationSec === undefined) return null;
  return v.height >= v.width && v.durationSec <= SHORTS_MAX_SEC ? "short" : "regular";
}

export const YOUTUBE_FORMAT_LABEL: Record<YouTubeFormat, string> = {
  short: "YouTube Short",
  regular: "Regular YouTube video",
};

/** "1080 × 1920"; null until known. */
export function resolutionLabel(v: Partial<VideoShape>): string | null {
  return v.width && v.height ? `${v.width} × ${v.height}` : null;
}

export function orientation(v: Partial<VideoShape>): "vertical" | "square" | "landscape" | null {
  if (!v.width || !v.height) return null;
  return v.height > v.width ? "vertical" : v.height === v.width ? "square" : "landscape";
}
