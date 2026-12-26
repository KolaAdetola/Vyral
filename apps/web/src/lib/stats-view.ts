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

/* ───────────── Stats post picker, removal and "last checked" ───────────── */

export type StatsPlatform = "YOUTUBE" | "TIKTOK" | "INSTAGRAM";
const PLATFORM_ORDER: StatsPlatform[] = ["YOUTUBE", "TIKTOK", "INSTAGRAM"];
const PLATFORM_LABEL: Record<StatsPlatform, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok", INSTAGRAM: "Instagram" };

/** The confirm text for "Remove from Vywal", word for word. */
export const REMOVE_CONFIRM =
  "This removes the post from Vywal only. The video stays on YouTube or TikTok until you delete it there.";
export const TIKTOK_DELETED_NOTE = "TikTok doesn't tell Vywal when a video is deleted. Use Remove to tidy this list.";
export const LAG_NOTE = "Platforms can lag up to 48 hours.";

/** fmtWhen inside a sentence: "just now", "2 min ago", "3 h ago", "on 14 Dec". */
export function whenInSentence(d: Date, now: Date): string {
  const s = fmtWhen(d, now);
  if (s === "Just now") return "just now";
  return s.endsWith(" ago") ? s : `on ${s}`;
}

/** The Stats subtitle: when Vywal last checked this post, and the platforms' lag. */
export function checkedLine(checkedAt: Date | null, now: Date): string {
  return checkedAt ? `Last checked ${whenInSentence(checkedAt, now)}. ${LAG_NOTE}` : `Not checked yet. ${LAG_NOTE}`;
}

export interface StatsTargetLike {
  platform: StatsPlatform;
  removedOnPlatformAt: Date | null;
  statsCheckedAt: Date | null;
  metrics: Snapshot[];
}

/** The latest successful check of any account: its recorded time, else its newest snapshot. */
export function lastChecked(targets: Pick<StatsTargetLike, "statsCheckedAt" | "metrics">[]): Date | null {
  let best: Date | null = null;
  for (const t of targets) {
    const at = t.statsCheckedAt ?? t.metrics.at(-1)?.fetchedAt ?? null;
    if (at && (!best || at > best)) best = at;
  }
  return best;
}

/** A video removed on its platform is left out of the totals. */
export const isCounted = (t: Pick<StatsTargetLike, "removedOnPlatformAt">) => !t.removedOnPlatformAt;

/** Totals across the accounts still counted, from each one's latest snapshot. Null when none has numbers. */
export function statsTotals(targets: Pick<StatsTargetLike, "removedOnPlatformAt" | "metrics">[]): Record<MetricKey, number> | null {
  const latest = targets.filter(isCounted).map((t) => t.metrics.at(-1)).filter((m): m is Snapshot => !!m);
  if (latest.length === 0) return null;
  return Object.fromEntries(METRIC_KEYS.map((k) => [k, latest.reduce((sum, m) => sum + m[k], 0)])) as Record<MetricKey, number>;
}

export interface StatsPostLike {
  archivedAt: Date | null;
  targets: { status: string; platform: StatsPlatform; removedOnPlatformAt: Date | null }[];
}

/** Platforms the post went live on, in a fixed order, once each. */
export function livePlatforms(p: StatsPostLike): StatsPlatform[] {
  const on = new Set(p.targets.filter((t) => t.status === "PUBLISHED").map((t) => t.platform));
  return PLATFORM_ORDER.filter((x) => on.has(x));
}

export type StatsPostTone = "ok" | "warn" | "muted";

/** One word or two for the picker row: where the post stands now. */
export function statsPostStatus(p: StatsPostLike): { label: string; tone: StatsPostTone } {
  if (p.archivedAt) return { label: "Removed from Vywal", tone: "muted" };
  const published = p.targets.filter((t) => t.status === "PUBLISHED");
  const gone = published.filter((t) => t.removedOnPlatformAt);
  if (published.length > 0 && gone.length === published.length) {
    const names = PLATFORM_ORDER.filter((x) => gone.some((t) => t.platform === x)).map((x) => PLATFORM_LABEL[x]);
    return { label: `Removed on ${names.join(" and ")}`, tone: "muted" };
  }
  if (p.targets.some((t) => t.status === "FAILED")) return { label: "Partly published", tone: "warn" };
  return { label: "Published", tone: "ok" };
}
