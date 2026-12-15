/**
 * How posts and stats read on screen (design/source/app.dc.html "Posts" and "Stats"). Pure, so
 * every rule is unit-tested.
 */

export type PostCategory = "progress" | "failed" | "published";
export const POST_FILTERS = [
  ["all", "All"],
  ["progress", "In progress"],
  ["failed", "Failed"],
  ["published", "Published"],
] as const;
export type PostFilter = (typeof POST_FILTERS)[number][0];

export const parseFilter = (v: unknown): PostFilter =>
  POST_FILTERS.some(([k]) => k === v) ? (v as PostFilter) : "all";

/** A post is Failed if any account failed, In progress while any is queued or posting, else Published. */
export function postCategory(statuses: string[]): PostCategory {
  if (statuses.some((s) => s === "FAILED")) return "failed";
  if (statuses.some((s) => s === "QUEUED" || s === "POSTING")) return "progress";
  return "published";
}

/** 950 → "950", 1_234 → "1.2K", 12_345 → "12K", 1_250_000 → "1.3M" (the design's fmt). */
export function fmtCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`;
  return String(n);
}

/** "Just now", "12 min ago", "3 h ago", then the date. */
export function fmtWhen(d: Date, now: Date): string {
  const min = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

/** The post's name in lists: its title, else the first line of its caption. */
export function postTitle(title: string | null | undefined, caption: string | null | undefined): string {
  const t = title?.trim();
  if (t) return t;
  const line = caption?.trim().split("\n")[0]?.trim();
  if (!line) return "Untitled post";
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

export const METRIC_KEYS = ["views", "likes", "comments", "shares"] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export interface Snapshot {
  fetchedAt: Date;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

/** SVG polyline points for a sparkline in a 120 x 36 box. Flat in the middle with one point. */
export function sparkPoints(values: number[], w = 120, h = 36): string {
  if (values.length === 0) return "";
  if (values.length === 1) return `0,${h / 2} ${w},${h / 2}`;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}
const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Growth in the last 24 hours: the latest snapshot minus the last one taken at least a day ago.
 * A post younger than a day counts everything as today. Null when there is nothing to compare.
 */
export function deltaToday(series: Snapshot[], key: MetricKey, publishedAt: Date | null, now: Date): number | null {
  const latest = series.at(-1);
  if (!latest) return null;
  const dayAgo = now.getTime() - 86_400_000;
  if (publishedAt && publishedAt.getTime() > dayAgo) return latest[key];
  const base = [...series].reverse().find((s) => s.fetchedAt.getTime() <= dayAgo);
  return base ? Math.max(0, latest[key] - base[key]) : null;
}

/** Why a published account has no numbers yet. */
export function noStatsReason(platform: string, externalPostId: string | null, publishedAt: Date | null, now: Date): string {
  if (platform === "TIKTOK" && externalPostId?.startsWith("v_pub")) {
    return "TikTok only shares numbers for public videos. This one was posted as private.";
  }
  if (publishedAt && now.getTime() - publishedAt.getTime() < 3_600_000) {
    return "Numbers appear about an hour after a post goes live.";
  }
  return "No numbers yet. Vywal checks again soon.";
}
