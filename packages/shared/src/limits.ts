import type { Platform } from "./adapter";

/**
 * MVP video limits (all platforms): MP4 or MOV, up to 60 seconds, up to 200 MB.
 * 200 MB because a 60 s 1080p phone video is often 90 to 150 MB.
 */
export const VIDEO_LIMITS = {
  mimeTypes: ["video/mp4", "video/quicktime"] as const,
  maxDurationSec: 60,
  maxSizeBytes: 200 * 1024 * 1024,
} as const;

/** Resumable multipart upload to R2. R2 needs parts of 5 MiB or more (except the last). */
export const UPLOAD = {
  partSizeBytes: 8 * 1024 * 1024,
  parallelParts: 3,
  maxPartRetries: 5,
  /** S3/R2 allow at most 10,000 parts. 200 MB at 8 MB is 25 parts. */
  maxParts: 10_000,
  /** The most parts one video can have: 200 MB / 8 MB, rounded up. */
  maxPartsPerVideo: Math.ceil((200 * 1024 * 1024) / (8 * 1024 * 1024)),
  /** Part URLs signed per request. Small, because each link expires 15 minutes after signing. */
  signBatch: 6,
} as const;

/**
 * The video's thumbnail: one frame the browser captures while the video uploads, as a small JPEG.
 * Small enough to go through the API (it's an image, not video bytes, so rule 6 doesn't apply).
 */
export const THUMBNAIL = {
  mimeType: "image/jpeg",
  maxBytes: 200 * 1024,
  /** Shorts are portrait, so height is the long side. */
  maxHeight: 640,
  quality: 0.8,
  /** Seconds into the video to grab the frame (or 10% of a shorter video). */
  atSec: 1,
} as const;

/** True for JPEG bytes (they start FF D8 FF). Checked on the server; the client's type isn't trusted. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Per-platform text limits for the composer counters.
 * TODO(verify): confirm each number against the platform's current docs before relying on it.
 */
export const TEXT_LIMITS: Record<Platform, { title?: number; caption: number }> = {
  YOUTUBE: { title: 100, caption: 5000 },
  TIKTOK: { caption: 2200 }, // TikTok direct post uses a single title/caption field
  INSTAGRAM: { caption: 2200 },
};
