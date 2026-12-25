/**
 * The composer's cross-platform rules (design/source/app.dc.html "New post"): shared title and
 * caption, per-platform overrides, character counters and the "Must fix" / "Heads up" issues.
 * Pure, so every rule is unit-tested; the composer only renders what this returns.
 *
 * The request it builds is checked against the SAME createPostSchema the server runs (rule 7).
 * TikTok's own settings (privacy, consent, ...) live in ./tiktok-form.ts.
 */
import {
  MADE_FOR_KIDS_REQUIRED,
  TEXT_LIMITS,
  YOUTUBE_FORBIDDEN_CHARS,
  YOUTUBE_HASHTAGS_MAX,
  YOUTUBE_TAGS_MAX_CHARS,
  appendHashtags,
  countHashtagsInText,
  createPostSchema,
  youtubeTagsLength,
  type YouTubeCategoryId,
  type YouTubePrivacy,
} from "@vywal/shared";
import type { TikTokFormValues } from "./tiktok-form";

export type ComposerPlatform = "YOUTUBE" | "TIKTOK";

export const YT_TITLE_LIMIT = TEXT_LIMITS.YOUTUBE.title!;
export const YT_CAPTION_LIMIT = TEXT_LIMITS.YOUTUBE.caption;
export const TT_CAPTION_LIMIT = TEXT_LIMITS.TIKTOK.caption;
/** YouTube ignores every hashtag on a video that has more than this many. */
export const YT_MAX_HASHTAGS = YOUTUBE_HASHTAGS_MAX;

export const YT_PRIVACY_LABELS: Record<YouTubePrivacy, string> = {
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
};

/** YouTube's help page on deciding whether a video is made for kids. */
export const MADE_FOR_KIDS_HELP_URL = "https://support.google.com/youtube/answer/9528076";

export interface ComposerText {
  title: string;
  caption: string;
  youtube: { on: boolean; title: string; caption: string };
  tiktok: { on: boolean; caption: string };
}

export const EMPTY_TEXT: ComposerText = {
  title: "",
  caption: "",
  youtube: { on: false, title: "", caption: "" },
  tiktok: { on: false, caption: "" },
};

/** What each platform will actually get, before the hashtag chips are added. */
export function effectiveText(t: ComposerText) {
  return {
    ytTitle: t.youtube.on ? t.youtube.title : t.title,
    ytCaption: t.youtube.on ? t.youtube.caption : t.caption,
    ttCaption: t.tiktok.on ? t.tiktok.caption : t.caption,
  };
}

/**
 * The text each platform is sent: its own caption (shared or customized) with the hashtag chips at
 * the end. YouTube gets them in the description, never the title. A tag already written in that
 * caption isn't repeated.
 */
export function finalText(t: ComposerText, hashtags: readonly string[] = []) {
  const e = effectiveText(t);
  return { ...e, ytCaption: appendHashtags(e.ytCaption, hashtags), ttCaption: appendHashtags(e.ttCaption, hashtags) };
}

/** Turning "Customize for X" on starts from the shared text, as in the design. */
export function customize(t: ComposerText, platform: ComposerPlatform, on: boolean): ComposerText {
  if (platform === "YOUTUBE") {
    return { ...t, youtube: on ? { on, title: t.title, caption: t.caption } : { on, title: "", caption: "" } };
  }
  return { ...t, tiktok: on ? { on, caption: t.caption } : { on, caption: "" } };
}

export const countHashtags = (text: string) => (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
const SHORTS = /#shorts(?![\p{L}\p{N}_])/iu;
export const removeShorts = (text: string) => text.replace(/\s*#shorts(?![\p{L}\p{N}_])/giu, "").trim();

/** YouTube tags from the comma-separated field: trimmed, a leading # dropped, no blanks or repeats. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of text.split(",")) {
    const tag = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ").replace(/[<>]/g, "").slice(0, 100).trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

/** "Use video name": a file name without its extension. */
export const titleFromVideoName = (name: string) => name.replace(/\.(mp4|mov)$/i, "").trim().slice(0, YT_TITLE_LIMIT);

const n = (x: number) => x.toLocaleString("en");
const chars = (x: number) => `${n(x)} character${x === 1 ? "" : "s"}`;

export interface Counter {
  text: string;
  extra: string;
  state: "ok" | "near" | "over";
}

/** "1,234 / 2,200", turning amber in the last 10% and red when over. */
export function counter(len: number, max: number): Counter {
  const over = len > max;
  const near = !over && len > max * 0.9;
  return {
    text: `${n(len)} / ${n(max)}`,
    extra: over ? `${n(len - max)} over` : near ? `${n(max - len)} left` : "",
    state: over ? "over" : near ? "near" : "ok",
  };
}

/** "12 of 15 hashtags": amber at the limit, red past it (YouTube then ignores them all). */
export function hashtagCounter(count: number, max: number): Counter {
  return {
    text: `${count} of ${max} hashtags`,
    extra: count > max ? `remove ${count - max}` : "",
    state: count > max ? "over" : count === max ? "near" : "ok",
  };
}

/** The strictest caption limit among the selected platforms, for the shared caption's counter. */
export function strictLimit(platforms: Set<ComposerPlatform>): { name: string; max: number } | null {
  if (platforms.has("TIKTOK")) return { name: "TikTok", max: TT_CAPTION_LIMIT };
  if (platforms.has("YOUTUBE")) return { name: "YouTube", max: YT_CAPTION_LIMIT };
  return null;
}

export type IssueField = "video" | "accounts" | "title" | "caption" | ComposerPlatform;
export type IssueFix = "useVideoName" | "customizeTikTok" | "removeShorts";

export interface Issue {
  level: "err" | "warn";
  /** Where it is shown: next to that field, or in that platform's tab. */
  field: IssueField;
  platform: ComposerPlatform | null;
  text: string;
  fix?: IssueFix;
}

export function composerIssues(input: {
  text: ComposerText;
  platforms: Set<ComposerPlatform>;
  hasVideo: boolean;
  /** For "Use video name". */
  videoName?: string;
  /** YouTube's "made for kids" answer; null until the user picks one (no default). */
  youtubeMadeForKids?: boolean | null;
  youtubeTags?: string[];
  /** The hashtag chips, added to the end of each platform's caption. */
  hashtags?: string[];
}): Issue[] {
  const { text: t, platforms } = input;
  const yt = platforms.has("YOUTUBE");
  const tt = platforms.has("TIKTOK");
  const chips = input.hashtags ?? [];
  const { ytTitle, ytCaption: ytOwn, ttCaption: ttOwn } = effectiveText(t);
  const { ytCaption, ttCaption } = finalText(t, chips);
  const ytTitleField: IssueField = t.youtube.on ? "YOUTUBE" : "title";
  const ytCapField: IssueField = t.youtube.on ? "YOUTUBE" : "caption";
  const ttCapField: IssueField = t.tiktok.on ? "TIKTOK" : "caption";
  const issues: Issue[] = [];
  const add = (level: Issue["level"], field: IssueField, platform: ComposerPlatform | null, text: string, fix?: IssueFix) =>
    issues.push({ level, field, platform, text, ...(fix ? { fix } : {}) });

  if (!input.hasVideo) add("err", "video", null, "No video selected. Choose one from your library or upload one.");
  if (platforms.size === 0) add("err", "accounts", null, "No account selected. Pick at least one account to post to.");

  if (yt && !ytTitle.trim()) {
    add(
      "err",
      ytTitleField,
      "YOUTUBE",
      "YouTube needs a title. Add a short one that says what the video is about.",
      !t.youtube.on && input.videoName ? "useVideoName" : undefined,
    );
  }
  if (yt && (input.youtubeMadeForKids ?? null) === null) add("err", "YOUTUBE", "YOUTUBE", MADE_FOR_KIDS_REQUIRED);
  if (yt && ytTitle.length > YT_TITLE_LIMIT) {
    add("err", ytTitleField, "YOUTUBE", `The title is ${chars(ytTitle.length - YT_TITLE_LIMIT)} over YouTube's limit of ${YT_TITLE_LIMIT}. Shorten it.`);
  }
  if (yt && (YOUTUBE_FORBIDDEN_CHARS.test(ytTitle) || YOUTUBE_FORBIDDEN_CHARS.test(ytCaption))) {
    add("err", t.youtube.on ? "YOUTUBE" : YOUTUBE_FORBIDDEN_CHARS.test(ytTitle) ? "title" : "caption", "YOUTUBE", "YouTube doesn't allow < or > in titles or captions. Remove them.");
  }
  if (yt && ytOwn.length > YT_CAPTION_LIMIT) {
    add("err", ytCapField, "YOUTUBE", `This caption is ${chars(ytOwn.length - YT_CAPTION_LIMIT)} over YouTube's limit of ${n(YT_CAPTION_LIMIT)}. Shorten it.`);
  } else if (yt && ytCaption.length > YT_CAPTION_LIMIT) {
    const over = chars(ytCaption.length - YT_CAPTION_LIMIT);
    add("err", "YOUTUBE", "YOUTUBE", `With the hashtags, the description is ${over} over YouTube's limit of ${n(YT_CAPTION_LIMIT)}. Remove ${over} or some hashtags.`);
  }
  if (tt && ttOwn.length <= TT_CAPTION_LIMIT && ttCaption.length > TT_CAPTION_LIMIT) {
    const over = chars(ttCaption.length - TT_CAPTION_LIMIT);
    add("err", "TIKTOK", "TIKTOK", `With the hashtags, the TikTok caption is ${over} over TikTok's limit of ${n(TT_CAPTION_LIMIT)}. Remove ${over} or some hashtags.`);
  }
  if (tt && ttOwn.length > TT_CAPTION_LIMIT) {
    add(
      "err",
      ttCapField,
      "TIKTOK",
      `This caption is ${chars(ttOwn.length - TT_CAPTION_LIMIT)} over TikTok's limit of ${n(TT_CAPTION_LIMIT)}. ${t.tiktok.on ? "Shorten it." : "Shorten it, or write a shorter one just for TikTok."}`,
      t.tiktok.on ? undefined : "customizeTikTok",
    );
  }
  const tagChars = youtubeTagsLength(input.youtubeTags ?? []);
  if (yt && tagChars > YOUTUBE_TAGS_MAX_CHARS) {
    add("err", "YOUTUBE", "YOUTUBE", `Tags are ${chars(tagChars - YOUTUBE_TAGS_MAX_CHARS)} over YouTube's limit of ${YOUTUBE_TAGS_MAX_CHARS}. Remove some.`);
  }
  const tags = countHashtagsInText(ytCaption);
  if (yt && tags > YT_MAX_HASHTAGS && chips.length) {
    // The chips pushed it over: block, since YouTube would then drop every hashtag.
    add("err", "YOUTUBE", "YOUTUBE", `YouTube ignores every hashtag when a video has more than ${YT_MAX_HASHTAGS}. This description has ${tags}: remove ${tags - YT_MAX_HASHTAGS}.`);
  } else if (yt && tags > YT_MAX_HASHTAGS) {
    add("warn", ytCapField, "YOUTUBE", `YouTube ignores every hashtag when there are more than ${YT_MAX_HASHTAGS}. You have ${tags}.`);
  }
  if (tt && SHORTS.test(ttCaption)) {
    add("warn", ttCapField, "TIKTOK", "#Shorts only works on YouTube. On TikTok it does nothing.", t.tiktok.on ? "removeShorts" : "customizeTikTok");
  }
  if (tt && !ttCaption.trim()) {
    add("warn", ttCapField, "TIKTOK", "TikTok caption is empty. That's allowed, but a caption helps people find the video.");
  }
  return issues;
}

export interface SelectedAccount {
  id: string;
  platform: ComposerPlatform;
}

/** The POST /api/posts body. Overrides are sent only for platforms that are customized. */
export function buildPostBody(input: {
  requestId: string;
  videoId: string;
  text: ComposerText;
  accounts: SelectedAccount[];
  youtubePrivacy: YouTubePrivacy;
  /** Sent only once answered: the server refuses a YouTube target without it. */
  youtubeMadeForKids: boolean | null;
  /** Optional; sent only when set. */
  youtubeTags?: string[];
  youtubeCategory?: YouTubeCategoryId | "";
  tiktok: TikTokFormValues;
  /** The hashtag chips. When there are any, each platform is sent its caption with them added. */
  hashtags?: string[];
}) {
  const { text: t } = input;
  const chips = input.hashtags ?? [];
  const final = finalText(t, chips);
  return {
    requestId: input.requestId,
    videoId: input.videoId,
    sharedTitle: t.title.trim() || undefined,
    sharedCaption: t.caption,
    targets: input.accounts.map((a) =>
      a.platform === "YOUTUBE"
        ? {
            socialAccountId: a.id,
            platform: a.platform,
            ...(t.youtube.on ? { titleOverride: t.youtube.title, captionOverride: t.youtube.caption } : {}),
            ...(chips.length ? { captionOverride: final.ytCaption } : {}),
            platformOptions: {
              privacyStatus: input.youtubePrivacy,
              ...(input.youtubeMadeForKids === null ? {} : { madeForKids: input.youtubeMadeForKids }),
              ...(input.youtubeTags?.length ? { tags: input.youtubeTags } : {}),
              ...(input.youtubeCategory ? { categoryId: input.youtubeCategory } : {}),
            },
          }
        : {
            socialAccountId: a.id,
            platform: a.platform,
            ...(t.tiktok.on || chips.length ? { captionOverride: final.ttCaption } : {}),
            platformOptions: input.tiktok,
          },
    ),
  };
}

/** The server's own check, run in the browser before Publish: the first problem, or null. */
export function schemaProblem(body: unknown): string | null {
  const r = createPostSchema.safeParse(body);
  return r.success ? null : (r.error.issues[0]?.message ?? "Something in this post isn't valid.");
}

// ── Calm validation ────────────────────────────────────────────────────────

/** One line of the quiet checklist in "What will happen". Never red: done or not done yet. */
export interface ChecklistItem {
  key: string;
  /** "Video chosen". */
  label: string;
  /** For the hint under Publish: "choose a video". */
  todo: string;
  done: boolean;
}

/**
 * What Publish still needs, in on-screen order: a video, an account, then each selected platform's
 * required settings. Mistakes (a caption that's too long, a forbidden character) aren't here: they
 * show beside their field once the user has been there (see visibleIssues).
 */
export function composerChecklist(input: {
  hasVideo: boolean;
  platforms: Set<ComposerPlatform>;
  ytTitle: string;
  youtubeMadeForKids: boolean | null;
  /** null while TikTok isn't selected. */
  tiktok: null | {
    loaded: boolean;
    privacyChosen: boolean;
    needsDisclosureChoice: boolean;
    consented: boolean;
  };
}): ChecklistItem[] {
  const items: ChecklistItem[] = [
    { key: "video", label: "Video chosen", todo: "choose a video", done: input.hasVideo },
    { key: "accounts", label: "Account chosen", todo: "pick an account", done: input.platforms.size > 0 },
  ];
  if (input.platforms.has("YOUTUBE")) {
    items.push(
      { key: "yt-title", label: "YouTube title added", todo: "add a YouTube title", done: !!input.ytTitle.trim() },
      {
        key: "yt-kids",
        label: "Made for kids answered",
        todo: "answer YouTube's made-for-kids question",
        done: input.youtubeMadeForKids !== null,
      },
    );
  }
  const tt = input.tiktok;
  if (tt && !tt.loaded) {
    items.push({ key: "tt-loading", label: "TikTok settings loaded", todo: "wait for your TikTok settings", done: false });
  } else if (tt) {
    items.push({ key: "tt-privacy", label: "TikTok visibility chosen", todo: "choose who can view it on TikTok", done: tt.privacyChosen });
    if (tt.needsDisclosureChoice) {
      items.push({ key: "tt-disclosure", label: "Disclosure type chosen", todo: "choose Your brand, Branded content or both", done: false });
    }
    items.push({ key: "tt-consent", label: "TikTok terms agreed", todo: "agree to TikTok's terms", done: tt.consented });
  }
  return items;
}

/** "Choose a video and pick an account", naming at most three things, for the hint under Publish. */
export function missingHint(items: ChecklistItem[], problems = 0): string | null {
  const todo = items.filter((i) => !i.done).map((i) => i.todo);
  if (todo.length === 0) {
    return problems > 0 ? `Fix ${problems === 1 ? "the problem" : `${problems} problems`} in the form to publish.` : null;
  }
  const shown = todo.length > 3 ? [...todo.slice(0, 2), `${todo.length - 2} more things`] : todo;
  const joined = shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
  return `${joined[0]!.toUpperCase()}${joined.slice(1)}.`;
}

/**
 * Which issues to show beside their fields. Nothing on first load: a field's issues appear once the
 * user has left it (touched), or for every field once they've tried to publish. Each issue once.
 */
export function visibleIssues(issues: Issue[], state: { attempted: boolean; touched: ReadonlySet<IssueField> }): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    if (!state.attempted && !state.touched.has(i.field)) return false;
    if (seen.has(i.text)) return false;
    seen.add(i.text);
    return true;
  });
}

// ── Per-platform cards and "What will happen" ──────────────────────────────

/** The muted one-liner in a platform card's header: what's still needed, or how it will post. */
export function platformSummary(
  platform: ComposerPlatform,
  input: {
    ytTitle: string;
    youtubeMadeForKids: boolean | null;
    youtubeVisibility: string;
    /** null while TikTok's settings load. */
    tiktokVisibility: string | null | undefined;
    tiktokLoaded: boolean;
  },
): { text: string; needsAttention: boolean } {
  if (platform === "YOUTUBE") {
    if (!input.ytTitle.trim()) return { text: "Title not added", needsAttention: true };
    if (input.youtubeMadeForKids === null) return { text: "Made for kids not answered", needsAttention: true };
    return { text: `${input.youtubeVisibility}, post now`, needsAttention: false };
  }
  if (!input.tiktokLoaded) return { text: "Loading TikTok settings…", needsAttention: true };
  if (!input.tiktokVisibility) return { text: "Visibility not chosen", needsAttention: true };
  return { text: `${input.tiktokVisibility}, post now`, needsAttention: false };
}

/** "Vywal test (YouTube) · Private · now" for each selected account. */
export function summaryLine(name: string, platform: ComposerPlatform, visibility: string | null): string {
  return `${name} (${platform === "YOUTUBE" ? "YouTube" : "TikTok"}) · ${visibility ?? "Visibility not chosen"} · now`;
}
