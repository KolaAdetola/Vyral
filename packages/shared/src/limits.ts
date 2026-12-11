import type { Platform } from "./adapter";

/**
 * MVP video limits (all platforms): MP4 or MOV, up to 60 seconds, up to 50 MB.
 */
export const VIDEO_LIMITS = {
  mimeTypes: ["video/mp4", "video/quicktime"] as const,
  maxDurationSec: 60,
  maxSizeBytes: 50 * 1024 * 1024,
} as const;

/**
 * Per-platform text limits for the composer counters.
 * TODO(verify): confirm each number against the platform's current docs before relying on it.
 */
export const TEXT_LIMITS: Record<Platform, { title?: number; caption: number }> = {
  YOUTUBE: { title: 100, caption: 5000 },
  TIKTOK: { caption: 2200 }, // TikTok direct post uses a single title/caption field
  INSTAGRAM: { caption: 2200 },
};
