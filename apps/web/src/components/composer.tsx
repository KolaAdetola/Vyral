"use client";

/**
 * "New post" from design/source/app.dc.html. Top to bottom, which is also the keyboard order:
 * Video, Shared content, Accounts, Per platform, then "What will happen" with Publish. On wide
 * screens the video and "What will happen" sit on the left (the latter sticky, so Publish stays in
 * view) and the form sections on the right; on phones it's one column in the same order.
 *
 * YouTube and TikTok share a title and caption; each can be customized in its own card. The rules
 * (counters, "Must fix" / "Heads up" issues, the request body) live in lib/composer-form.ts.
 *
 * TikTok rules win over the design (design/README.md): the creator's settings are fetched when a
 * TikTok account is picked, nothing is pre-chosen, the consent text sits directly above Publish (so
 * there is no sticky mobile publish bar), and nothing is sent to TikTok or queued until Publish.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Link as LinkIcon,
  LoaderCircle,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import {
  PLAN_LIMIT_ERROR,
  YOUTUBE_CATEGORIES,
  YOUTUBE_PRIVACY,
  YOUTUBE_HASHTAGS_MAX,
  YOUTUBE_TAGS_MAX_CHARS,
  countHashtagsInText,
  withHiddenTags,
  youtubeTagsLength,
  type YouTubeCategoryId,
  type YouTubePrivacy,
} from "@vywal/shared";
import { newRequestId, postJson } from "@/lib/upload-client";
import {
  EMPTY_TIKTOK_FORM,
  MUSIC_USAGE_URL,
  PRIVACY_LABELS,
  tiktokSettingsChecklist,
  updateTikTokForm,
  viewTikTokForm,
  type TikTokFormValues,
} from "@/lib/tiktok-form";
import { draftKey, isEmptyDraft, parseDraft, serializeDraft, type ComposerDraft } from "@/lib/composer-draft";
import { LEGAL_CONTACT_EMAIL } from "@/lib/site";
import type { HashtagSetView } from "@/lib/hashtag-store";
import { HashtagField } from "./hashtag-field";
import {
  EMPTY_TEXT,
  MADE_FOR_KIDS_HELP_URL,
  TT_CAPTION_LIMIT,
  YT_CAPTION_LIMIT,
  YT_PRIVACY_LABELS,
  YT_TITLE_LIMIT,
  buildPostBody,
  composerChecklist,
  composerIssues,
  counter,
  customize,
  effectiveText,
  finalText,
  hashtagCounter,
  missingHint,
  parseTags,
  platformSummary,
  removeShorts,
  schemaProblem,
  strictLimit,
  summaryLine,
  titleFromVideoName,
  visibleIssues,
  type ChecklistItem,
  type ComposerPlatform,
  type ComposerText,
  type Issue,
  type IssueField,
  type IssueFix,
} from "@/lib/composer-form";
import { fmtDuration } from "@/lib/format";
import { ConnectButton } from "@/components/account-actions";
import { ComposerVideo } from "@/components/composer-video";
import { PostStatus } from "@/components/post-status";
import { TikTokSettings, type Creator } from "@/components/tiktok-panel";
import { VideoUpload, type UploadedVideo } from "@/components/video-upload";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Corners,
  Input,
  Kicker,
  Label,
  PlatformMark,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  buttonClass,
  cx,
} from "@/components/ui";

export interface ComposerVideo {
  id: string;
  label: string;
  durationSec: number;
  sizeText?: string;
}
export interface ComposerAccount {
  id: string;
  platform: ComposerPlatform;
  displayName: string;
  avatarUrl: string | null;
  status: string;
}

type CreatorState =
  | { kind: "loading" }
  | { kind: "ready"; info: Creator }
  | { kind: "error"; message: string; errorType?: string };

const PLATFORMS: ComposerPlatform[] = ["YOUTUBE", "TIKTOK"];
const NAME: Record<ComposerPlatform, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok" };
/** The design's default visibility for YouTube; "private" while Vywal is unaudited (the only option then). */
const defaultYtPrivacy = (privateOnly: boolean): YouTubePrivacy => (privateOnly ? "private" : "public");

/** Stands in for the real id in the in-browser schema check; the real one is made on Publish. */
const CHECK_ONLY_REQUEST_ID = "00000000-0000-4000-8000-000000000000";

/** The consent line shown while TikTok's settings load (the same words the form uses without branded content). */
const DEFAULT_TT_CONSENT = {
  text: "By posting, you agree to TikTok's Music Usage Confirmation.",
  links: [{ label: "Music Usage Confirmation", href: MUSIC_USAGE_URL }],
};

/** creator_info for the picked TikTok account, read fresh each time one is picked (TikTok rule). */
function useCreatorInfo(accountId: string | null): CreatorState | null {
  const [result, setResult] = useState<{ accountId: string; state: CreatorState } | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    fetch(`/api/accounts/${accountId}/creator-info`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        setResult({
          accountId,
          state: res.ok
            ? { kind: "ready", info: data as Creator }
            : { kind: "error", message: data.error ?? "Couldn't load your TikTok settings.", errorType: data.errorType },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ accountId, state: { kind: "error", message: "Couldn't reach Vywal. Check your connection and try again." } });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);
  if (!accountId) return null;
  return result?.accountId === accountId ? result.state : { kind: "loading" };
}

export function Composer({
  videos: initialVideos,
  accounts,
  workspaceName,
  initialVideoId,
  firstUpload = false,
  youtubePrivateOnly = true,
  tiktokPrivateOnly = true,
  workspaceId,
  userId,
  usage,
  billingEnabled = false,
  hashtagSets = [],
  recentHashtags = [],
}: {
  videos: ComposerVideo[];
  accounts: ComposerAccount[];
  workspaceName: string;
  initialVideoId?: string;
  /** The workspace has never had a video: show the first-run "Step 3 of 3" kicker until one is uploaded. */
  firstUpload?: boolean;
  /** Until the YouTube API audit passes, every YouTube upload is private. */
  youtubePrivateOnly?: boolean;
  /** Until TikTok audits Vywal, only "Only me" can be picked. */
  tiktokPrivateOnly?: boolean;
  /** For the draft's storage key: one draft per workspace and user, in this browser. */
  workspaceId: string;
  userId: string;
  /** This month's posts against the plan, shown quietly under Publish. limit null = unlimited. */
  usage?: { used: number; limit: number | null };
  /** BILLING_ENABLED: without it there are no plan links to follow. */
  billingEnabled?: boolean;
  /** The workspace's saved hashtag sets and recent hashtags. */
  hashtagSets?: HashtagSetView[];
  recentHashtags?: string[];
}) {
  const [videos, setVideos] = useState(initialVideos);
  const [videoId, setVideoId] = useState(initialVideos.some((v) => v.id === initialVideoId) ? initialVideoId! : "");
  const [selected, setSelected] = useState<string[]>([]); // nothing pre-selected
  const [text, setText] = useState<ComposerText>(EMPTY_TEXT);
  const [ytPrivacy, setYtPrivacy] = useState<YouTubePrivacy>(() => defaultYtPrivacy(youtubePrivateOnly));
  const [ytTags, setYtTags] = useState(""); // comma-separated, as typed
  const [ytCategory, setYtCategory] = useState<YouTubeCategoryId | "">("");
  // Hashtag chips: added to the end of each platform's caption when posting, never on their own.
  const [hashtags, setHashtags] = useState<string[]>([]);
  // "Also add as hidden tags": off unless the user turns it on.
  const [ytHiddenTags, setYtHiddenTags] = useState(false);
  const [sets, setSets] = useState(hashtagSets);
  const [recent, setRecent] = useState(recentHashtags);
  // No default: this is the creator's own declaration to YouTube.
  const [ytKids, setYtKids] = useState<boolean | null>(null);
  // Each platform card opens by itself while something in it is required; after that the user decides.
  const [openCards, setOpenCards] = useState<Partial<Record<ComposerPlatform, boolean>>>({});
  // TikTok's form belongs to one creator: picking a different TikTok account starts it fresh.
  const [ttForm, setTtForm] = useState<{ accountId: string | null; values: TikTokFormValues }>({ accountId: null, values: EMPTY_TIKTOK_FORM });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; errorType?: string; platform?: ComposerPlatform } | null>(null);
  const [postId, setPostId] = useState<string | null>(null);
  // One id per Publish sequence: a double tap or a retried request returns the same post. Made on
  // the first Publish, not while rendering (Next refuses random values during prerender).
  const [requestId, setRequestId] = useState<string | null>(null);
  // Calm validation: nothing is red until the user leaves a field or tries to publish.
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<IssueField>>(() => new Set());
  const [attemptTick, setAttemptTick] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  // Draft: restored once on mount, then saved a moment after each change.
  const storageKey = draftKey(workspaceId, userId);
  const [draftReady, setDraftReady] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "restored">("idle");
  // What's in storage now; the form differs from it while a save is pending ("Saving…").
  const [savedAs, setSavedAs] = useState<string | null>(null);

  const video = videos.find((v) => v.id === videoId) ?? null;
  const picked = selected.map((id) => accounts.find((a) => a.id === id)).filter((a): a is ComposerAccount => !!a);
  const platforms = new Set(picked.map((a) => a.platform));
  const ttAccount = picked.find((a) => a.platform === "TIKTOK") ?? null;
  const ttValues = ttForm.accountId === ttAccount?.id ? ttForm.values : EMPTY_TIKTOK_FORM;
  const creator = useCreatorInfo(ttAccount?.id ?? null);
  const info = creator?.kind === "ready" ? creator.info : null;

  const eff = effectiveText(text);
  const fin = finalText(text, hashtags);
  const ttView = ttAccount && info ? viewTikTokForm(ttValues, info, fin.ttCaption, video?.durationSec ?? null, { privateOnly: tiktokPrivateOnly }) : null;
  const ttChecklist = !ttAccount
    ? []
    : ttView
      ? tiktokSettingsChecklist(ttValues, ttView)
      : [creator?.kind === "error" ? "Your TikTok settings didn't load. See the TikTok card." : "Wait for your TikTok settings to load."];
  const videoName = video && /\.(mp4|mov)$/i.test(video.label) ? video.label : undefined;
  const ownTags = parseTags(ytTags);
  const hidden = ytHiddenTags && hashtags.length ? withHiddenTags(ownTags, hashtags) : { tags: ownTags, dropped: [] as string[] };
  const tags = hidden.tags;
  const issues = composerIssues({ text, platforms, hasVideo: !!video, videoName, youtubeMadeForKids: ytKids, youtubeTags: tags, hashtags });
  const errors = issues.filter((i) => i.level === "err");
  const body = video
    ? buildPostBody({
        requestId: requestId ?? CHECK_ONLY_REQUEST_ID,
        videoId: video.id,
        text,
        accounts: picked,
        youtubePrivacy: ytPrivacy,
        youtubeMadeForKids: ytKids,
        youtubeTags: tags,
        youtubeCategory: ytCategory,
        tiktok: ttValues,
        hashtags,
      })
    : null;
  // The server's own schema as a last check, once nothing more specific is left to say.
  const leftover = errors.length === 0 && ttChecklist.length === 0 && body ? schemaProblem(body) : null;
  const openIssues = [...errors.map((i) => i.text), ...ttChecklist, ...(leftover ? [leftover] : [])];
  const checklist = composerChecklist({
    hasVideo: !!video,
    platforms,
    ytTitle: eff.ytTitle,
    youtubeMadeForKids: ytKids,
    tiktok: ttAccount
      ? {
          loaded: !!ttView,
          privacyChosen: !!ttValues.privacyLevel,
          needsDisclosureChoice: !!ttView?.needsDisclosureChoice,
          consented: ttValues.userConsented,
        }
      : null,
  });
  const ready = checklist.every((i) => i.done) && openIssues.length === 0 && !!body && (!ttAccount || !!ttView?.canPublish);
  const canPublish = ready && !submitting;
  // Problems that aren't a missing step (a caption over the limit, a forbidden character, ...).
  const problems = errors.filter((i) => i.field !== "video" && i.field !== "accounts").length + (ttView?.errors.length ?? 0) + (leftover ? 1 : 0);
  const hint = submitting ? null : missingHint(checklist, problems);
  const shown = visibleIssues(issues, { attempted, touched });
  const ytVisibility = youtubePrivateOnly ? "Private" : YT_PRIVACY_LABELS[ytPrivacy];
  const ttVisibility = ttValues.privacyLevel ? (PRIVACY_LABELS[ttValues.privacyLevel] ?? ttValues.privacyLevel) : null;
  const summaries = Object.fromEntries(
    PLATFORMS.map((p) => [
      p,
      platformSummary(p, {
        ytTitle: eff.ytTitle,
        youtubeMadeForKids: ytKids,
        youtubeVisibility: ytVisibility,
        tiktokVisibility: ttVisibility,
        tiktokLoaded: !!ttView,
      }),
    ]),
  ) as Record<ComposerPlatform, ReturnType<typeof platformSummary>>;
  const cardNeeds: Record<ComposerPlatform, boolean> = {
    YOUTUBE: summaries.YOUTUBE.needsAttention || errors.some((i) => i.platform === "YOUTUBE"),
    TIKTOK: summaries.TIKTOK.needsAttention || !!ttView?.needsDisclosureChoice || errors.some((i) => i.platform === "TIKTOK"),
  };
  const touch = (field: IssueField) => setTouched((prev) => (prev.has(field) ? prev : new Set(prev).add(field)));

  // After a Publish attempt, take the user to the first thing to fix.
  useEffect(() => {
    if (!attemptTick) return;
    rootRef.current?.querySelector<HTMLElement>("[data-issues]")?.focus();
  }, [attemptTick]);

  function edit(next: ComposerText) {
    setSubmitError(null);
    setText(next);
  }
  function setTt(patch: Partial<TikTokFormValues>) {
    setSubmitError(null);
    setTtForm({ accountId: ttAccount?.id ?? null, values: updateTikTokForm(ttValues, patch) });
  }
  function toggle(a: ComposerAccount) {
    setSubmitError(null);
    setSelected((list) => {
      if (list.includes(a.id)) return list.filter((id) => id !== a.id);
      // One TikTok account per post: its settings belong to that creator.
      const others = a.platform === "TIKTOK" ? list.filter((id) => accounts.find((x) => x.id === id)?.platform !== "TIKTOK") : list;
      return [...others, a.id];
    });
  }
  function fix(kind: IssueFix) {
    if (kind === "useVideoName" && videoName) edit({ ...text, title: titleFromVideoName(videoName) });
    if (kind === "customizeTikTok") {
      edit(customize(text, "TIKTOK", true));
      setOpenCards((o) => ({ ...o, TIKTOK: true }));
    }
    if (kind === "removeShorts") edit({ ...text, tiktok: { ...text.tiktok, caption: removeShorts(text.tiktok.caption) } });
  }

  // Restore the draft, if this browser has one for this workspace and user.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(storageKey);
    } catch {
      // Storage blocked (private mode): the composer just works without drafts.
    }
    const d = parseDraft(stored, {
      videoIds: new Set(initialVideos.map((v) => v.id)),
      accountIds: new Set(accounts.filter((a) => a.status === "ACTIVE").map((a) => a.id)),
      youtubePrivateOnly,
    });
    // Runs once, after hydration, so the server and first client render match.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (d && !isEmptyDraft(d)) {
      if (!initialVideoId) setVideoId(d.videoId);
      setText(d.text);
      setSelected(d.selected);
      setYtPrivacy(d.ytPrivacy);
      setYtKids(d.ytKids);
      setYtTags(d.ytTags);
      setYtCategory(d.ytCategory);
      setHashtags(d.hashtags);
      setYtHiddenTags(d.ytHiddenTags);
      setTtForm(d.tiktok);
      setSavedAs(serializeDraft(d));
      setSaveState("restored");
    }
    setDraftReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Only on mount: later changes are the user's, not the stored draft's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draft: ComposerDraft = {
    videoId,
    text,
    selected,
    ytPrivacy,
    ytKids,
    ytTags,
    ytCategory,
    hashtags,
    ytHiddenTags,
    tiktok: ttForm,
  };
  const serialized = serializeDraft(draft);
  const empty = isEmptyDraft(draft);
  const pendingSave = draftReady && !postId && serialized !== savedAs && !(empty && savedAs === null);
  useEffect(() => {
    if (!draftReady || postId) return;
    const timer = window.setTimeout(() => {
      try {
        if (empty) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, serialized);
        setSavedAs(empty ? null : serialized);
        setSaveState(empty ? "idle" : "saved");
      } catch {
        setSaveState("idle");
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [serialized, empty, draftReady, postId, storageKey]);

  function clearDraft() {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // nothing stored
    }
    setSavedAs(null);
    setSaveState("idle");
  }

  function addUploaded(v: UploadedVideo) {
    const entry = { id: v.id, label: v.name, durationSec: v.durationSec, sizeText: v.sizeText };
    setVideos((list) => [entry, ...list.filter((x) => x.id !== v.id)]);
    setVideoId(v.id);
  }

  async function publish() {
    if (submitting) return;
    if (!canPublish || !body) {
      setAttempted(true);
      // Open every card that still needs something, so its errors are visible.
      setOpenCards((o) => ({ ...o, ...Object.fromEntries([...platforms].filter((p) => cardNeeds[p]).map((p) => [p, true])) }));
      setAttemptTick((n) => n + 1);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const id = requestId ?? newRequestId();
    setRequestId(id);
    try {
      const { postId } = await postJson<{ postId: string }>("/api/posts", { ...body, requestId: id });
      clearDraft();
      setPostId(postId);
      if (hashtags.length) {
        // Only for the Recent row: a failure here doesn't matter to the post.
        postJson<{ recent: string[] }>("/api/hashtags/recent", { tags: hashtags })
          .then((r) => setRecent(r.recent))
          .catch(() => {});
      }
    } catch (e) {
      const err = e as Error & { errorType?: string };
      // Name the platform when the message does, so Reconnect opens the right one.
      const platform = /youtube/i.test(err.message) ? "YOUTUBE" : /tiktok/i.test(err.message) ? "TIKTOK" : undefined;
      setSubmitError({ message: err.message, errorType: err.errorType, platform });
    } finally {
      setSubmitting(false);
    }
  }

  /** "Discard draft": back to an empty form, and forget the stored draft. */
  function discardDraft() {
    startOver();
    setVideoId("");
  }

  function startOver() {
    clearDraft();
    setPostId(null);
    setText(EMPTY_TEXT);
    setSelected([]);
    setYtPrivacy(defaultYtPrivacy(youtubePrivateOnly));
    setYtTags("");
    setYtCategory("");
    setHashtags([]);
    setYtHiddenTags(false);
    setOpenCards({});
    setYtKids(null);
    setTtForm({ accountId: null, values: EMPTY_TIKTOK_FORM });
    setRequestId(null);
    setAttempted(false);
    setTouched(new Set());
  }

  const header = (
    <div className="flex flex-col gap-1">
      <Link href="/app" className={buttonClass("ghost", "-ml-1.5 self-start text-foreground")}>
        <ArrowLeft size={18} aria-hidden />
        Library
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
        <h1>New post</h1>
        {postId ? null : <SaveStatus state={pendingSave ? "saving" : saveState} onDiscard={discardDraft} />}
      </div>
      {firstUpload && videos.length === 0 ? <Kicker className="mt-1">Step 3 of 3 · First upload</Kicker> : null}
    </div>
  );

  if (postId) {
    return (
      <>
        {header}
        <PostStatus postId={postId} onNewPost={startOver} />
      </>
    );
  }

  const at = (field: IssueField) => <IssueList id={`${field}-issues`} issues={shown.filter((i) => i.field === field)} onFix={fix} />;
  const describedBy = (field: IssueField, ...ids: string[]) =>
    [...ids, shown.some((i) => i.field === field) ? `${field}-issues` : null].filter(Boolean).join(" ") || undefined;
  const invalid = (field: IssueField) => shown.some((i) => i.field === field && i.level === "err");

  /* ───────────── Video ───────────── */
  const videoSection = (
    <Card as="section" aria-label="Video" className="lg:col-start-1 lg:row-start-1">
      {video ? (
        <>
          <h4>Video</h4>
          <ComposerVideo video={video} onReplace={() => setVideoId("")} />
        </>
      ) : (
        <>
          <h4>Video</h4>
          {videos.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="video-select">From library</Label>
              <Select
                id="video-select"
                value=""
                onChange={(e) => setVideoId(e.target.value)}
                aria-invalid={invalid("video") || undefined}
                aria-describedby={describedBy("video")}
              >
                <option value="" disabled>
                  Choose a video
                </option>
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} ({fmtDuration(v.durationSec)})
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <VideoUpload onUploaded={addUploaded} compact />
          {at("video")}
        </>
      )}
    </Card>
  );

  /* ───────────── Accounts ───────────── */
  const groups = PLATFORMS.map((p) => ({ platform: p, list: accounts.filter((a) => a.platform === p) })).filter((g) => g.list.length);
  const accountsSection = (
    <Card as="section" aria-labelledby="accounts-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="accounts-h">Accounts</h4>
        <span aria-live="polite" className="text-[13px] font-semibold">
          {picked.length ? `${picked.length} selected` : "None selected"}
        </span>
      </div>
      {accounts.length === 0 ? (
        <div className="flex flex-col items-start gap-2.5 border border-dashed border-divider p-4">
          <LinkIcon size={24} aria-hidden className="text-accent-700" />
          <div className="font-semibold">No accounts connected yet</div>
          <p className="text-sm text-pretty text-muted">
            Connect a YouTube channel or TikTok account to {workspaceName} to choose where this video goes. You&apos;ll
            approve access on their site.
          </p>
          <Link href="/app/accounts" className={buttonClass("primary")}>
            <Plus size={18} aria-hidden />
            Connect an account
          </Link>
        </div>
      ) : (
        groups.map((g) => (
          <div
            key={g.platform}
            role="group"
            aria-label={`${NAME[g.platform]} accounts`}
            aria-describedby={describedBy("accounts")}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center gap-2 text-[13px] font-semibold text-muted">
              <PlatformMark platform={g.platform} size={16} />
              {NAME[g.platform]}
              {g.platform === "TIKTOK" && g.list.length > 1 ? (
                <span className="font-normal">· one TikTok account per post</span>
              ) : null}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
              {g.list.map((a) => (
                <AccountChoice key={a.id} account={a} on={selected.includes(a.id)} onToggle={() => toggle(a)} />
              ))}
            </div>
          </div>
        ))
      )}
      {accounts.length > 0 && !accounts.some((a) => a.status === "ACTIVE") ? (
        <Alert tone="danger">Every account here needs reconnecting before you can post.</Alert>
      ) : null}
      {at("accounts")}
      <div className="flex min-h-12 items-center gap-3 border border-dashed border-divider px-3 text-sm text-muted">
        <PlatformMark platform="INSTAGRAM" size={18} className="opacity-60 grayscale" />
        <span className="flex-1">Instagram is coming soon.</span>
        <Badge tone="outline">Soon</Badge>
      </div>
    </Card>
  );

  /* ───────────── Shared content ───────────── */
  const strict = strictLimit(platforms);
  const capCount = counter(text.caption.length, strict?.max ?? TT_CAPTION_LIMIT);
  const titleCount = counter(text.title.length, YT_TITLE_LIMIT);
  const sharedSection = (
    <Card
      as="section"
      title="Shared content"
      description="Changes here update every platform that isn't customized."
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Label htmlFor="title">Title · used by YouTube, optional elsewhere</Label>
          {text.title || platforms.has("YOUTUBE") ? <Count c={titleCount} id="title-count" /> : null}
        </div>
        <Input
          id="title"
          value={text.title}
          onChange={(e) => edit({ ...text, title: e.target.value })}
          onBlur={() => touch("title")}
          placeholder="What is the video about?"
          aria-invalid={invalid("title") || undefined}
          aria-describedby={describedBy("title", "title-count")}
        />
        {at("title")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="caption">Caption</Label>
        <Textarea
          id="caption"
          value={text.caption}
          onChange={(e) => edit({ ...text, caption: e.target.value })}
          onBlur={() => touch("caption")}
          placeholder="Say something about the video. Hashtags work on both platforms."
          aria-invalid={invalid("caption") || undefined}
          aria-describedby={describedBy("caption", "caption-count")}
        />
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs">
          <Count c={capCount} id="caption-count" />
          {strict ? <span className="text-muted">Strictest limit: {strict.name}, {strict.max.toLocaleString("en")}</span> : null}
        </div>
        {at("caption")}
      </div>
      <HashtagField
        tags={hashtags}
        onChange={(next) => {
          setSubmitError(null);
          setHashtags(next);
        }}
        sets={sets}
        onSetsChange={setSets}
        recent={recent}
      />
    </Card>
  );

  /* ───────────── Per platform ───────────── */
  const platformSection =
    picked.length === 0 ? (
      <section aria-labelledby="platforms-h" className="flex flex-col gap-1 px-1">
        <h4 id="platforms-h">Per platform</h4>
        <p className="text-sm text-muted">Pick an account to see its settings.</p>
      </section>
    ) : (
      <section aria-labelledby="platforms-h" className="flex flex-col gap-3">
        <div className="px-1">
          <h4 id="platforms-h">Per platform</h4>
          <p className="text-[13px] text-muted">Each platform uses the shared text unless you customize it.</p>
        </div>
        {PLATFORMS.filter((p) => platforms.has(p)).map((p) => {
          const own = picked.filter((a) => a.platform === p);
          const isTt = p === "TIKTOK";
          // TikTok rule: the creator's own nickname and avatar, even while the card is closed.
          const name = isTt && info ? info.nickname : own.map((a) => a.displayName).join(", ");
          const avatar = isTt && info?.avatarUrl ? info.avatarUrl : own[0]?.avatarUrl ?? null;
          return (
            <PlatformCard
              key={p}
              platform={p}
              name={name}
              avatarUrl={avatar}
              summary={summaries[p]}
              open={openCards[p] ?? cardNeeds[p]}
              onToggle={() => setOpenCards((o) => ({ ...o, [p]: !(o[p] ?? cardNeeds[p]) }))}
            >
              {p === "YOUTUBE" ? (
                <YouTubePanel
                  text={text}
                  edit={edit}
                  privacy={ytPrivacy}
                  setPrivacy={(v) => {
                    setSubmitError(null);
                    setYtPrivacy(v);
                  }}
                  madeForKids={ytKids}
                  setMadeForKids={(v) => {
                    setSubmitError(null);
                    setYtKids(v);
                  }}
                  tags={ytTags}
                  setTags={(v) => {
                    setSubmitError(null);
                    setYtTags(v);
                  }}
                  category={ytCategory}
                  setCategory={(v) => {
                    setSubmitError(null);
                    setYtCategory(v);
                  }}
                  privateOnly={youtubePrivateOnly}
                  hashtags={hashtags}
                  hiddenTags={ytHiddenTags}
                  setHiddenTags={(v) => {
                    setSubmitError(null);
                    setYtHiddenTags(v);
                  }}
                  sentTags={tags}
                  droppedTags={hidden.dropped}
                  issues={at("YOUTUBE")}
                  onLeave={() => touch("YOUTUBE")}
                  describedBy={describedBy("YOUTUBE")}
                />
              ) : (
                <div className="flex flex-col gap-4">
                  <TikTokText text={text} edit={edit} hashtags={hashtags} issues={at("TIKTOK")} onLeave={() => touch("TIKTOK")} />
                  {creator?.kind === "loading" ? (
                    <div className="flex flex-col gap-3" aria-busy="true">
                      <Spinner label="Loading your TikTok settings" />
                      <Skeleton className="h-11" />
                      <Skeleton className="h-32" />
                    </div>
                  ) : null}
                  {creator?.kind === "error" ? (
                    <Alert
                      tone="danger"
                      action={
                        creator.errorType === "AUTH_EXPIRED" ? (
                          <ConnectButton
                            variant="secondary"
                            label="Reconnect"
                            reconnectHandle={ttAccount?.displayName ?? "TikTok"}
                            platform="TIKTOK"
                            className="min-h-9 bg-background text-sm"
                          />
                        ) : null
                      }
                    >
                      {creator.message}
                    </Alert>
                  ) : null}
                  {info && ttView ? (
                    <TikTokSettings info={info} view={ttView} values={ttValues} set={setTt} privateOnly={tiktokPrivateOnly} />
                  ) : null}
                </div>
              )}
            </PlatformCard>
          );
        })}
      </section>
    );

  /* ───────────── What will happen ───────────── */
  const summarySection = (
    <Card as="section" aria-labelledby="summary-h" className="lg:sticky lg:top-4 lg:col-start-1 lg:row-span-2 lg:row-start-2 lg:self-start">
      <h4 id="summary-h">What will happen</h4>
      {picked.length ? (
        <ul aria-label="Posts" aria-live="polite" className="flex flex-col gap-2">
          {picked.map((a) => {
            const yt = a.platform === "YOUTUBE";
            const name = !yt && info ? info.nickname : a.displayName;
            const avatar = !yt && info?.avatarUrl ? info.avatarUrl : a.avatarUrl;
            return (
              <li key={a.id} className="flex min-h-9 items-center gap-2.5 text-sm">
                <Avatar src={avatar} name={name} size={28} platform={a.platform} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{summaryLine(name, a.platform, yt ? ytVisibility : ttVisibility)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <Checklist items={checklist} />

      {submitError ? (
        <Alert
          tone={submitError.errorType === PLAN_LIMIT_ERROR ? "warning" : "danger"}
          title={submitError.errorType === PLAN_LIMIT_ERROR ? "Upgrade or buy credits" : "Publishing didn't start."}
          action={
            submitError.errorType === PLAN_LIMIT_ERROR ? (
              <span className="flex flex-wrap gap-2">
                {billingEnabled ? (
                  <Link href="/app/billing" className={buttonClass("secondary", "min-h-9 bg-background text-sm")}>
                    See plans
                  </Link>
                ) : null}
                <Button type="button" variant="secondary" disabled className="min-h-9 text-sm">
                  Coming soon
                </Button>
              </span>
            ) : submitError.errorType === "AUTH_EXPIRED" && submitError.platform ? (
              <ConnectButton
                variant="secondary"
                label="Reconnect"
                platform={submitError.platform}
                reconnectHandle={picked.find((a) => a.platform === submitError.platform)?.displayName ?? NAME[submitError.platform]}
                className="min-h-9 bg-background text-sm"
              />
            ) : null
          }
        >
          {submitError.message} Nothing was posted, and everything you wrote is still here.
        </Alert>
      ) : null}

      {/* TikTok consent, directly above Publish whenever TikTok is selected: required before Publish turns on */}
      {ttAccount ? (
        <Checkbox
          id="tiktok-consent"
          checked={ttValues.userConsented}
          disabled={!ttView}
          onChange={(checked) => setTt({ userConsented: checked })}
          label={
            <span className="font-normal">
              {(ttView?.consent ?? DEFAULT_TT_CONSENT).text}{" "}
              {(ttView?.consent ?? DEFAULT_TT_CONSENT).links.map((l, i) => (
                <span key={l.href}>
                  {i > 0 ? " · " : ""}
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-accent-700 underline">
                    {l.label}
                  </a>
                </span>
              ))}
            </span>
          }
        />
      ) : null}
      <PublishButton
        ready={canPublish}
        submitting={submitting}
        hint={hint}
        onClick={publish}
        label={picked.length ? `Publish to ${picked.length} account${picked.length > 1 ? "s" : ""}` : "Publish"}
      />
      {usage ? (
        <p className="text-[13px] text-muted tabular-nums">
          {usage.limit === null
            ? `${usage.used} post${usage.used === 1 ? "" : "s"} this month`
            : `${usage.used} of ${usage.limit} posts used this month`}
        </p>
      ) : null}
    </Card>
  );

  return (
    <>
      {header}
      <div
        ref={rootRef}
        className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start"
      >
        {videoSection}
        <div className="flex min-w-0 flex-col gap-6 lg:col-start-2 lg:row-span-3 lg:row-start-1">
          {sharedSection}
          {accountsSection}
          {platformSection}
        </div>
        {summarySection}
      </div>
      <a
        href={`mailto:${LEGAL_CONTACT_EMAIL}?subject=${encodeURIComponent("Vywal beta feedback")}`}
        className="inline-flex min-h-11 items-center gap-2 self-start text-sm text-muted no-underline hover:text-foreground"
      >
        <MessageSquare size={16} aria-hidden />
        Share feedback
      </a>
    </>
  );
}

function AccountChoice({ account: a, on, onToggle }: { account: ComposerAccount; on: boolean; onToggle: () => void }) {
  const usable = a.status === "ACTIVE";
  return (
    <div
      className={cx(
        "flex items-center border transition-colors motion-reduce:transition-none",
        on ? "border-accent bg-accent/10 shadow-[inset_0_0_0_1px_var(--color-accent)]" : "border-divider hover:border-foreground/40",
        usable ? "" : "border-dashed",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        disabled={!usable}
        onClick={onToggle}
        className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5 text-left disabled:cursor-not-allowed"
      >
        <span
          aria-hidden
          className={cx(
            "flex size-[18px] shrink-0 items-center justify-center border-[1.5px]",
            on ? "border-accent bg-accent text-background" : "border-muted",
            usable ? "" : "opacity-50",
          )}
        >
          {on ? <Check size={14} strokeWidth={2.5} /> : null}
        </span>
        <span className={usable ? "" : "opacity-50"}>
          <Avatar src={a.avatarUrl} name={a.displayName} size={36} platform={a.platform} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-snug">
          <span className="truncate font-medium">{a.displayName}</span>
          <span className={cx("inline-flex items-center gap-1 text-xs", usable ? "text-foreground/75" : "text-err")}>
            {usable ? <CircleCheck size={13} aria-hidden /> : <CircleAlert size={13} aria-hidden />}
            {usable ? "Connected" : "Needs reconnect"}
          </span>
        </span>
        {on ? (
          <CircleCheck size={18} aria-hidden className="ml-auto shrink-0 text-accent-700" />
        ) : null}
      </button>
      {!usable ? (
        <ConnectButton
          variant="secondary"
          label="Reconnect"
          reconnectHandle={a.displayName}
          platform={a.platform}
          className="mr-2 min-h-10 shrink-0 text-sm"
        />
      ) : null}
    </div>
  );
}

function YouTubePanel({
  text,
  edit,
  privacy,
  setPrivacy,
  madeForKids,
  setMadeForKids,
  tags,
  setTags,
  category,
  setCategory,
  privateOnly,
  hashtags,
  hiddenTags,
  setHiddenTags,
  sentTags,
  droppedTags,
  issues,
  onLeave,
  describedBy,
}: {
  text: ComposerText;
  edit: (t: ComposerText) => void;
  privacy: YouTubePrivacy;
  setPrivacy: (p: YouTubePrivacy) => void;
  madeForKids: boolean | null;
  setMadeForKids: (v: boolean) => void;
  tags: string;
  setTags: (v: string) => void;
  category: YouTubeCategoryId | "";
  setCategory: (v: YouTubeCategoryId | "") => void;
  privateOnly: boolean;
  hashtags: string[];
  hiddenTags: boolean;
  setHiddenTags: (v: boolean) => void;
  /** The tags YouTube will get: the user's own, plus the hashtag words when hidden tags are on. */
  sentTags: string[];
  /** Hashtag words that didn't fit in the 500 characters. */
  droppedTags: string[];
  issues: ReactNode;
  /** The user left a YouTube field: its issues may show now. */
  onLeave: () => void;
  describedBy?: string;
}) {
  const ids = { sw: useId(), title: useId(), caption: useId(), vis: useId(), kids: useId(), tags: useId(), cat: useId(), hidden: useId() };
  const { ytTitle, ytCaption } = effectiveText(text);
  const finalCaption = finalText(text, hashtags).ytCaption;
  const titleCount = counter(ytTitle.length, YT_TITLE_LIMIT);
  const capCount = counter(ytCaption.length, YT_CAPTION_LIMIT);
  const finalCount = counter(finalCaption.length, YT_CAPTION_LIMIT);
  const tagCount = counter(youtubeTagsLength(sentTags), YOUTUBE_TAGS_MAX_CHARS);
  const hashtagTotal = countHashtagsInText(finalCaption);
  const on = text.youtube.on;
  const options = privateOnly ? (["private"] as const) : YOUTUBE_PRIVACY;
  return (
    <div className="flex flex-col gap-4">
      <PanelStatus on={on} text={on ? "Customized for YouTube" : "Using the shared title and caption"} />
      <Switch id={ids.sw} label="Use a different title and description on YouTube" checked={on} onChange={(v) => edit(customize(text, "YOUTUBE", v))} />
      {on ? (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label htmlFor={ids.title}>Title (used by YouTube)</Label>
              <Count c={titleCount} />
            </div>
            <Input
              id={ids.title}
              value={text.youtube.title}
              onChange={(e) => edit({ ...text, youtube: { ...text.youtube, title: e.target.value } })}
              onBlur={onLeave}
              aria-describedby={describedBy}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label htmlFor={ids.caption}>Description</Label>
              <Count c={capCount} />
            </div>
            <Textarea
              id={ids.caption}
              value={text.youtube.caption}
              onChange={(e) => edit({ ...text, youtube: { ...text.youtube, caption: e.target.value } })}
              onBlur={onLeave}
              aria-describedby={describedBy}
            />
          </div>
          <button type="button" onClick={() => edit(customize(text, "YOUTUBE", false))} className={buttonClass("ghost", "-ml-1.5 self-start")}>
            <RotateCcw size={16} aria-hidden />
            Reset to shared
          </button>
        </>
      ) : (
        <SharedPreview
          lines={[text.title || "(no title yet)", text.caption || "(no description yet)"]}
          counts={[
            ["Title", titleCount],
            ["Description", capCount],
          ]}
        />
      )}
      {hashtags.length ? (
        <HashtagPreview
          label="Description YouTube gets"
          text={finalCaption}
          counts={[
            ["", finalCount],
            ["", hashtagCounter(hashtagTotal, YOUTUBE_HASHTAGS_MAX)],
          ]}
          note={`YouTube allows up to ${YOUTUBE_HASHTAGS_MAX} hashtags and ignores all of them if there are more. The hashtags go in the description, not the title.`}
        />
      ) : null}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Label htmlFor={ids.tags}>Tags (optional)</Label>
          <Count c={tagCount} id={`${ids.tags}-count`} />
        </div>
        <Input
          id={ids.tags}
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          onBlur={onLeave}
          placeholder="e.g. jollof, street food, Lagos"
          aria-describedby={[`${ids.tags}-hint`, `${ids.tags}-count`, describedBy].filter(Boolean).join(" ")}
        />
        <p id={`${ids.tags}-hint`} className="text-[13px] text-muted">
          Separate tags with commas. They help YouTube understand the video; viewers don&apos;t see them.
        </p>
        {hashtags.length ? (
          <Checkbox
            id={ids.hidden}
            label="Also add as hidden tags"
            hint={
              hiddenTags
                ? droppedTags.length
                  ? `Added what fits in 500 characters. Left out: ${droppedTags.join(", ")}.`
                  : `Adds the hashtag words to the tags above, without the #.`
                : "Copies the hashtag words into Tags, without the #. Off unless you turn it on."
            }
            checked={hiddenTags}
            onChange={setHiddenTags}
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <span id={ids.vis} className="text-sm font-medium">
          Visibility
        </span>
        {privateOnly ? (
          /* One allowed value: show it as a fact, not as a one-button choice that looks like a call to action. */
          <div aria-labelledby={ids.vis} aria-describedby={`${ids.vis}-note`} role="group" className="flex min-h-11 items-center gap-2 border border-divider px-3 text-sm">
            <Lock size={16} aria-hidden className="text-muted" />
            {YT_PRIVACY_LABELS.private}
          </div>
        ) : (
        <div role="radiogroup" aria-labelledby={ids.vis} className="flex border border-divider">
          {options.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={privacy === p}
              onClick={() => setPrivacy(p)}
              className={cx(
                "min-h-11 flex-1 cursor-pointer px-3 text-sm",
                privacy === p ? "bg-accent font-semibold text-background" : "hover:bg-foreground/4",
              )}
            >
              {YT_PRIVACY_LABELS[p]}
            </button>
          ))}
        </div>
        )}
        {privateOnly ? (
          <p id={`${ids.vis}-note`} className="text-[13px] text-muted">
            Public posting unlocks after Google&apos;s review.
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.cat}>Category (optional)</Label>
        <Select id={ids.cat} value={category} onChange={(e) => setCategory(e.target.value as YouTubeCategoryId | "")}>
          <option value="">YouTube&apos;s default</option>
          {(Object.entries(YOUTUBE_CATEGORIES) as [YouTubeCategoryId, string][]).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {/* Required, with no default: the creator's own declaration to YouTube (COPPA). */}
      <fieldset className="flex flex-col gap-1.5" aria-describedby={[`${ids.kids}-hint`, describedBy].filter(Boolean).join(" ")} onBlur={onLeave}>
        <legend className="mb-1 text-sm font-medium">Is this video made for kids? (required)</legend>
        {(
          [
            [true, "Yes, it's made for kids"],
            [false, "No, it's not made for kids"],
          ] as const
        ).map(([value, label]) => (
          <label key={label} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input
              type="radio"
              name={ids.kids}
              checked={madeForKids === value}
              onChange={() => setMadeForKids(value)}
              className="size-[18px] shrink-0 cursor-pointer accent-accent"
            />
            {label}
          </label>
        ))}
        <p id={`${ids.kids}-hint`} className="text-[13px] text-pretty text-muted">
          YouTube requires every creator to answer this. Videos made for kids have comments and some other features
          turned off.{" "}
          <a href={MADE_FOR_KIDS_HELP_URL} target="_blank" rel="noopener noreferrer" className="text-accent-700 underline">
            How to decide
          </a>
        </p>
      </fieldset>
      {issues}
    </div>
  );
}

/**
 * One selected platform's settings, folded under a header that says who it posts as and what's
 * still needed. Opens by itself while something is required.
 */
function PlatformCard({
  platform,
  name,
  avatarUrl,
  summary,
  open,
  onToggle,
  children,
}: {
  platform: ComposerPlatform;
  name: string;
  avatarUrl: string | null;
  summary: { text: string; needsAttention: boolean };
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = useId();
  return (
    <Card as="div" className="gap-0 p-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-foreground/3"
      >
        <Avatar src={avatarUrl} name={name} size={32} platform={platform} />
        <span className="flex min-w-0 flex-1 flex-col leading-snug">
          <span className="flex min-w-0 items-center gap-2">
            <PlatformMark platform={platform} size={16} />
            <span className="truncate font-semibold">{name}</span>
          </span>
          <span className="truncate text-[13px] text-muted">
            <span className="sr-only">{NAME[platform]}: </span>
            {summary.text}
          </span>
        </span>
        <ChevronDown
          size={20}
          aria-hidden
          className={cx("shrink-0 text-muted transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      <div id={bodyId} hidden={!open} className="border-t border-divider p-4">
        {children}
      </div>
    </Card>
  );
}

function TikTokText({
  text,
  edit,
  hashtags,
  issues,
  onLeave,
}: {
  text: ComposerText;
  edit: (t: ComposerText) => void;
  hashtags: string[];
  issues: ReactNode;
  onLeave: () => void;
}) {
  const ids = { sw: useId(), caption: useId() };
  const on = text.tiktok.on;
  const capCount = counter(effectiveText(text).ttCaption.length, TT_CAPTION_LIMIT);
  const finalCaption = finalText(text, hashtags).ttCaption;
  return (
    <>
      <PanelStatus on={on} text={`${on ? "Customized for TikTok" : "Using the shared caption"} · TikTok has no title`} />
      <Switch id={ids.sw} label="Use a different caption on TikTok" checked={on} onChange={(v) => edit(customize(text, "TIKTOK", v))} />
      {on ? (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label htmlFor={ids.caption}>TikTok caption</Label>
              <Count c={capCount} />
            </div>
            <Textarea
              id={ids.caption}
              value={text.tiktok.caption}
              onChange={(e) => edit({ ...text, tiktok: { ...text.tiktok, caption: e.target.value } })}
              onBlur={onLeave}
            />
          </div>
          <button type="button" onClick={() => edit(customize(text, "TIKTOK", false))} className={buttonClass("ghost", "-ml-1.5 self-start")}>
            <RotateCcw size={16} aria-hidden />
            Reset to shared
          </button>
        </>
      ) : (
        <SharedPreview lines={[text.caption || "(no caption yet)"]} counts={[["Caption", capCount]]} />
      )}
      {hashtags.length ? (
        <HashtagPreview label="Caption TikTok gets" text={finalCaption} counts={[["", counter(finalCaption.length, TT_CAPTION_LIMIT)]]} />
      ) : null}
      {issues}
    </>
  );
}

/** The exact caption a platform will get once the hashtag chips are added, with its counters. */
function HashtagPreview({ label, text, counts, note }: { label: string; text: string; counts: [string, ReturnType<typeof counter>][]; note?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-foreground/70">{label}</span>
      <p className="max-h-40 overflow-y-auto border border-divider px-3 py-2.5 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      <span className="flex flex-wrap gap-x-4 text-xs">
        {counts.map(([l, c], i) => (
          <Count key={i} c={c} label={l || undefined} />
        ))}
      </span>
      {note ? <p className="text-[13px] text-muted">{note}</p> : null}
    </div>
  );
}

function PanelStatus({ on, text }: { on: boolean; text: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[13px] text-muted">
      {on ? <Pencil size={15} aria-hidden /> : <LinkIcon size={15} aria-hidden />}
      {text}
    </div>
  );
}

function SharedPreview({ lines, counts }: { lines: string[]; counts: [string, ReturnType<typeof counter>][] }) {
  return (
    <div className="flex flex-col gap-1 bg-surface px-3 py-2.5 text-sm">
      {lines.map((l, i) => (
        <span key={i} className={cx("[overflow-wrap:anywhere]", i === 0 && lines.length > 1 ? "font-semibold" : "text-muted")}>
          {l.length > 180 ? `${l.slice(0, 180)}…` : l}
        </span>
      ))}
      <span className="flex flex-wrap gap-x-4 text-xs">
        {counts.map(([label, c]) => (
          <Count key={label} c={c} label={label} />
        ))}
      </span>
    </div>
  );
}

function Count({ c, id, label }: { c: ReturnType<typeof counter>; id?: string; label?: string }) {
  return (
    <span
      id={id}
      aria-live="polite"
      className={cx(
        "inline-flex items-center gap-1 text-xs tabular-nums",
        c.state === "over" ? "font-semibold text-err" : c.state === "near" ? "text-warn" : "text-muted",
      )}
    >
      {c.state === "over" ? <CircleAlert size={14} aria-hidden /> : c.state === "near" ? <TriangleAlert size={14} aria-hidden /> : null}
      {label ? `${label} ` : ""}
      {c.text}
      {c.extra ? ` · ${c.extra}` : ""}
    </span>
  );
}

const FIX_LABEL: Record<IssueFix, string> = {
  useVideoName: "Use video name",
  customizeTikTok: "Customize for TikTok",
  removeShorts: "Remove #Shorts",
};

/**
 * The design's inline "Must fix" / "Heads up" notes beside their field, with a one-tap fix where
 * there is one. Fields point at it with aria-describedby; after a Publish attempt the first list
 * on the page takes focus, so it is read out and scrolled into view.
 */
function IssueList({ id, issues, onFix }: { id: string; issues: Issue[]; onFix: (f: IssueFix) => void }) {
  if (!issues.length) return null;
  return (
    <div id={id} data-issues tabIndex={-1} className="flex flex-col gap-1.5 outline-offset-2">
      {issues.map((i) => {
        const err = i.level === "err";
        const Icon = err ? CircleAlert : TriangleAlert;
        return (
          <div
            key={i.text}
            className={cx("flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5 text-sm", err ? "bg-err-bg" : "bg-warn-bg")}
          >
            <Icon size={18} aria-hidden className={cx("shrink-0", err ? "text-err" : "text-warn")} />
            <span className="min-w-0 flex-[1_1_180px] text-pretty">
              {err ? <span className="sr-only">Error: </span> : <strong className="text-warn">Heads up: </strong>}
              {i.text}
            </span>
            {i.fix ? (
              <button type="button" onClick={() => onFix(i.fix!)} className={buttonClass("secondary", "min-h-9 bg-background text-sm")}>
                {FIX_LABEL[i.fix]}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** The quiet list in "What will happen": grey ticks for what's done, empty rings for what isn't. */
function Checklist({ items }: { items: ChecklistItem[] }) {
  const left = items.filter((i) => !i.done).length;
  return (
    <div className="flex flex-col gap-1">
      <p className="sr-only" aria-live="polite">
        {left ? `${left} step${left > 1 ? "s" : ""} left before you can publish.` : "Ready to publish."}
      </p>
      <ul className="flex flex-col">
        {items.map((i) => (
          <li key={i.key} className="flex min-h-8 items-center gap-2 text-[13px]">
            {i.done ? (
              <CircleCheck size={16} aria-hidden className="shrink-0 text-foreground/70" />
            ) : (
              <span aria-hidden className="size-4 shrink-0 rounded-full border-[1.5px] border-muted/70" />
            )}
            <span className={i.done ? "text-foreground/85" : "text-muted"}>
              {i.label}
              <span className="sr-only">{i.done ? ", done" : ", not done yet"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Publish. Until the post is ready it looks disabled (outline, still 3:1 against the panel) but
 * stays focusable and clickable: a click then shows what to fix beside each field. The hint under
 * it says what's missing, and is its accessible description and tooltip.
 */
function PublishButton({
  ready,
  submitting,
  hint,
  label,
  onClick,
}: {
  ready: boolean;
  submitting: boolean;
  hint: string | null;
  label: string;
  onClick: () => void;
}) {
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={onClick}
        aria-disabled={!ready || undefined}
        aria-describedby={hint ? hintId : undefined}
        title={!ready && hint ? hint : undefined}
        className={cx(
          "blueprint inline-flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-1.5 border px-4",
          "font-heading text-[17px] leading-tight font-semibold",
          ready
            ? "border-accent bg-accent text-background hover:bg-accent-600 active:bg-accent-700"
            : "border-accent-400 bg-transparent text-foreground/80 hover:bg-accent/6",
          submitting && "cursor-progress",
        )}
      >
        <Corners />
        {submitting ? <LoaderCircle size={18} aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
        {submitting ? "Starting…" : label}
      </button>
      {hint ? (
        <p id={hintId} className="text-[13px] text-pretty text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** "Saving…" / "Saved" at the top right of the title, read out politely, with a way to start over. */
function SaveStatus({ state, onDiscard }: { state: "idle" | "saving" | "saved" | "restored"; onDiscard: () => void }) {
  const label = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "restored" ? "Draft restored" : "";
  return (
    <div className="flex min-h-11 items-center gap-3 text-[13px] text-muted">
      <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
        {state === "saved" || state === "restored" ? <Check size={14} aria-hidden /> : null}
        {label}
      </span>
      {state !== "idle" ? (
        <button type="button" onClick={onDiscard} className="min-h-11 cursor-pointer px-1 text-[13px] text-accent-700 underline hover:text-accent">
          Discard draft
        </button>
      ) : null}
    </div>
  );
}
