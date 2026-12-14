"use client";

/**
 * "New post" from design/source/app.dc.html: Accounts, Shared content and Per platform on the
 * left; Video and "What will happen" (with Publish) on the right. On phones it is one column, in
 * the order video, accounts, caption, TikTok settings, publish.
 *
 * TikTok rules win over the design (design/README.md): the creator's settings are fetched when an
 * account is picked, nothing is pre-chosen, the consent text sits directly above Publish (so there
 * is no sticky mobile publish bar), and nothing is sent to TikTok or queued until Publish.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Briefcase, CircleAlert, CircleCheck, Info, Link as LinkIcon, LoaderCircle, Plus } from "lucide-react";
import { newRequestId, postJson } from "@/lib/upload-client";
import {
  EMPTY_TIKTOK_FORM,
  PRIVACY_LABELS,
  TIKTOK_CAPTION_LIMIT,
  publishChecklist,
  updateTikTokForm,
  viewTikTokForm,
  type TikTokFormValues,
} from "@/lib/tiktok-form";
import { fmtDuration } from "@/lib/format";
import { ConnectButton } from "@/components/account-actions";
import { PostStatus } from "@/components/post-status";
import { TikTokSettings, type Creator } from "@/components/tiktok-panel";
import { VideoUpload, type UploadedVideo } from "@/components/video-upload";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Checkbox,
  Kicker,
  Label,
  PlatformMark,
  Select,
  Skeleton,
  Spinner,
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
  displayName: string;
  avatarUrl: string | null;
  status: string;
}

type CreatorState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; info: Creator }
  | { kind: "error"; message: string; errorType?: string };

export function Composer({
  videos: initialVideos,
  accounts,
  workspaceName,
  initialVideoId,
  firstUpload = false,
}: {
  videos: ComposerVideo[];
  accounts: ComposerAccount[];
  workspaceName: string;
  initialVideoId?: string;
  /** The workspace has never had a video: show the first-run "Step 3 of 3" kicker until one is uploaded. */
  firstUpload?: boolean;
}) {
  const [videos, setVideos] = useState(initialVideos);
  const [videoId, setVideoId] = useState(initialVideos.some((v) => v.id === initialVideoId) ? initialVideoId! : "");
  const [accountId, setAccountId] = useState<string | null>(null); // nothing pre-selected
  const [caption, setCaption] = useState("");
  const [postId, setPostId] = useState<string | null>(null);
  const [round, setRound] = useState(0); // bumps to give the next post a fresh form and request id

  const video = videos.find((v) => v.id === videoId) ?? null;

  function addUploaded(v: UploadedVideo) {
    const entry = { id: v.id, label: v.name, durationSec: v.durationSec, sizeText: v.sizeText };
    setVideos((list) => [entry, ...list.filter((x) => x.id !== v.id)]);
    setVideoId(v.id);
  }

  const header = (
    <div className="flex flex-col gap-1">
      <Link href="/app" className={buttonClass("ghost", "-ml-1.5 self-start text-foreground")}>
        <ArrowLeft size={18} aria-hidden />
        Library
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
        <h1>New post</h1>
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
          <Briefcase size={15} aria-hidden />
          {workspaceName}
        </span>
      </div>
      {firstUpload && videos.length === 0 ? <Kicker className="mt-1">Step 3 of 3 · First upload</Kicker> : null}
    </div>
  );

  if (postId) {
    return (
      <>
        {header}
        <PostStatus
          postId={postId}
          onNewPost={() => {
            setPostId(null);
            setCaption("");
            setAccountId(null);
            setRound((r) => r + 1);
          }}
        />
      </>
    );
  }

  const videoSection = (
    <Card as="section" aria-label="Video" className="order-1 md:order-none">
      {video ? (
        <div className="flex flex-wrap items-start gap-3.5">
          {/* (g) A plain preview of the user's own file: no watermark or overlay added by Vywal */}
          <video
            key={video.id}
            src={`/api/videos/${video.id}/preview`}
            controls
            playsInline
            preload="metadata"
            aria-label="Video preview"
            className="aspect-9/16 w-[140px] shrink-0 border border-divider bg-black object-contain"
          />
          <div className="flex min-w-0 flex-[1_1_140px] flex-col gap-1">
            <div className="font-heading text-xl leading-tight font-semibold">{video.label}</div>
            <div className="text-[13px] text-muted">
              {fmtDuration(video.durationSec)}
              {video.sizeText ? ` · ${video.sizeText}` : ""}
            </div>
            <button type="button" onClick={() => setVideoId("")} className={buttonClass("ghost", "-ml-1.5 self-start")}>
              Change video
            </button>
          </div>
        </div>
      ) : (
        <>
          <h4>Video</h4>
          {videos.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="video-select">From library</Label>
              <Select id="video-select" value="" onChange={(e) => setVideoId(e.target.value)}>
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
        </>
      )}
    </Card>
  );

  const active = accounts.filter((a) => a.status === "ACTIVE");
  const accountsSection = (
    <Card as="section" aria-labelledby="accounts-h" className="order-2 md:order-none">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="accounts-h">Accounts</h4>
        <span aria-live="polite" className="text-[13px] font-semibold">
          {accountId ? "1 account selected" : "None selected"}
        </span>
      </div>
      {accounts.length === 0 ? (
        <div className="flex flex-col items-start gap-2.5 border border-dashed border-divider p-4">
          <LinkIcon size={24} aria-hidden className="text-accent-700" />
          <div className="font-semibold">No accounts connected yet</div>
          <p className="text-sm text-pretty text-muted">
            Connect a TikTok account to {workspaceName} to choose where this video goes. You&apos;ll approve access on
            their site.
          </p>
          <Link href="/app/accounts" className={buttonClass("primary")}>
            <Plus size={18} aria-hidden />
            Connect an account
          </Link>
        </div>
      ) : (
        <div role="radiogroup" aria-label="TikTok accounts" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-muted">
            <PlatformMark platform="TIKTOK" size={16} />
            TikTok
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
            {accounts.map((a) => {
              const on = a.id === accountId;
              const usable = a.status === "ACTIVE";
              return (
                <div
                  key={a.id}
                  className={cx(
                    "flex items-center border",
                    on ? "border-accent bg-accent/9" : "border-divider",
                    usable ? "" : "border-dashed",
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!usable}
                    onClick={() => setAccountId(a.id)}
                    className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5 text-left disabled:cursor-not-allowed"
                  >
                    <span
                      aria-hidden
                      className={cx(
                        "size-[18px] shrink-0 rounded-full border-[1.5px]",
                        on ? "border-accent bg-accent shadow-[inset_0_0_0_4px_var(--color-background)]" : "border-divider",
                        usable ? "" : "opacity-50",
                      )}
                    />
                    <span className={usable ? "" : "opacity-50"}>
                      <Avatar src={a.avatarUrl} name={a.displayName} size={36} platform="TIKTOK" />
                    </span>
                    <span className="flex min-w-0 flex-col leading-snug">
                      <span className="truncate font-medium">{a.displayName}</span>
                      <span
                        className={cx("inline-flex items-center gap-1 text-xs", usable ? "text-muted" : "text-err")}
                      >
                        {usable ? <CircleCheck size={13} aria-hidden /> : <CircleAlert size={13} aria-hidden />}
                        {usable ? "Connected" : "Needs reconnect"}
                      </span>
                    </span>
                  </button>
                  {!usable ? (
                    <ConnectButton
                      variant="secondary"
                      label="Reconnect"
                      reconnectHandle={a.displayName}
                      className="mr-2 min-h-10 shrink-0 text-sm"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {active.length === 0 && accounts.length > 0 ? (
        <Alert tone="danger">Every TikTok account here needs reconnecting before you can post.</Alert>
      ) : null}
      <div className="flex flex-col gap-1 text-[13px] text-muted">
        <span className="flex items-center gap-2">
          <PlatformMark platform="YOUTUBE" size={16} className="opacity-50" />
          YouTube posting is coming soon.
        </span>
        <span className="flex items-center gap-2">
          <PlatformMark platform="INSTAGRAM" size={16} className="opacity-50" />
          Instagram is coming soon.
        </span>
      </div>
    </Card>
  );

  return (
    <>
      {header}
      <ComposerBody
        // A different creator can allow different options, so the TikTok form starts fresh.
        key={`${accountId ?? "none"}:${round}`}
        accountId={accountId}
        account={accounts.find((a) => a.id === accountId) ?? null}
        video={video}
        caption={caption}
        setCaption={setCaption}
        videoSection={videoSection}
        accountsSection={accountsSection}
        onPublished={setPostId}
      />
    </>
  );
}

function ComposerBody({
  accountId,
  account,
  video,
  caption,
  setCaption,
  videoSection,
  accountsSection,
  onPublished,
}: {
  accountId: string | null;
  account: ComposerAccount | null;
  video: ComposerVideo | null;
  caption: string;
  setCaption: (c: string) => void;
  videoSection: ReactNode;
  accountsSection: ReactNode;
  onPublished: (postId: string) => void;
}) {
  const [creator, setCreator] = useState<CreatorState>(accountId ? { kind: "loading" } : { kind: "idle" });
  const [values, setValues] = useState<TikTokFormValues>(EMPTY_TIKTOK_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; errorType?: string } | null>(null);
  // One id per Publish sequence: a double tap or a retried request returns the same post.
  const requestId = useRef(newRequestId());

  useEffect(() => {
    if (!accountId) return;
    // creator_info is read fresh each time an account is picked (TikTok rule); nothing is posted.
    let cancelled = false;
    fetch(`/api/accounts/${accountId}/creator-info`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setCreator({ kind: "error", message: data.error ?? "Couldn't load your TikTok settings.", errorType: data.errorType });
        else setCreator({ kind: "ready", info: data as Creator });
      })
      .catch(() => !cancelled && setCreator({ kind: "error", message: "Couldn't reach Vywal. Check your connection and try again." }));
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const info = creator.kind === "ready" ? creator.info : null;
  const view = info ? viewTikTokForm(values, info, caption, video?.durationSec ?? null) : null;
  const checklist = publishChecklist(values, view, { hasVideo: !!video, hasAccount: !!accountId });
  const canPublish = !!view?.canPublish && !!video && checklist.length === 0 && !submitting;
  const set = (patch: Partial<TikTokFormValues>) => {
    setSubmitError(null);
    setValues((v) => updateTikTokForm(v, patch));
  };
  const captionTooLong = caption.length > TIKTOK_CAPTION_LIMIT;

  async function publish() {
    if (!video || !accountId || !canPublish) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { postId } = await postJson<{ postId: string }>("/api/posts", {
        requestId: requestId.current,
        videoId: video.id,
        sharedCaption: caption,
        targets: [{ socialAccountId: accountId, platform: "TIKTOK", platformOptions: values }],
      });
      onPublished(postId);
    } catch (e) {
      const err = e as Error & { errorType?: string };
      setSubmitError({ message: err.message, errorType: err.errorType });
    } finally {
      setSubmitting(false);
    }
  }

  const sharedSection = (
    <Card as="section" title="Shared content" description="The caption every selected account uses." className="order-3 md:order-none">
      <div className="flex flex-col gap-2">
        <Label htmlFor="caption">Caption</Label>
        <Textarea
          id="caption"
          value={caption}
          onChange={(e) => {
            setSubmitError(null);
            setCaption(e.target.value);
          }}
          placeholder="Say something about the video. Hashtags and @mentions work on TikTok."
          aria-invalid={captionTooLong}
          aria-describedby="caption-count"
        />
        <div id="caption-count" className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs">
          <span
            aria-live="polite"
            className={cx("inline-flex items-center gap-1 tabular-nums", captionTooLong ? "font-semibold text-err" : "text-muted")}
          >
            {captionTooLong ? <CircleAlert size={14} aria-hidden /> : null}
            {caption.length.toLocaleString("en")} / {TIKTOK_CAPTION_LIMIT.toLocaleString("en")}
          </span>
          <span className="text-muted">Strictest limit: TikTok, {TIKTOK_CAPTION_LIMIT.toLocaleString("en")}</span>
        </div>
      </div>
    </Card>
  );

  const platformSection = (
    <Card
      as="section"
      title="Per platform"
      description="Settings for each platform you post to."
      className="order-4 md:order-none"
    >
      {!accountId ? (
        <p className="text-sm text-muted">Select an account above to adjust its platform&apos;s settings.</p>
      ) : (
        <>
          <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-divider">
            <span
              role="tab"
              aria-selected="true"
              className="flex min-h-12 items-center gap-2 px-3 font-semibold whitespace-nowrap shadow-[inset_0_-2px_0_var(--color-accent)]"
            >
              <PlatformMark platform="TIKTOK" size={18} />
              TikTok
            </span>
          </div>
          {creator.kind === "loading" ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Spinner label="Loading your TikTok settings" />
              <Skeleton className="h-11" />
              <Skeleton className="h-32" />
            </div>
          ) : null}
          {creator.kind === "error" ? (
            <Alert
              tone="danger"
              action={
                creator.errorType === "AUTH_EXPIRED" ? (
                  <ConnectButton variant="secondary" label="Reconnect" reconnectHandle={account?.displayName ?? "TikTok"} className="min-h-9 bg-background text-sm" />
                ) : null
              }
            >
              {creator.message}
            </Alert>
          ) : null}
          {info && view ? <TikTokSettings info={info} view={view} values={values} set={set} /> : null}
        </>
      )}
    </Card>
  );

  const privacyLabel = values.privacyLevel ? PRIVACY_LABELS[values.privacyLevel] ?? values.privacyLevel : null;
  const summarySection = (
    <Card as="section" aria-labelledby="summary-h" className="order-5 md:order-none">
      <h4 id="summary-h">What will happen</h4>
      {!account ? (
        <p className="text-sm text-muted">Nothing selected yet. Pick an account.</p>
      ) : (
        <div className="flex flex-col gap-1.5 border-b border-divider pb-3">
          <div className="flex items-center gap-2.5">
            <Avatar src={info?.avatarUrl ?? account.avatarUrl} name={info?.nickname ?? account.displayName} size={32} platform="TIKTOK" />
            <span className="flex min-w-0 flex-1 flex-col leading-snug">
              <span className="truncate font-medium">{info?.nickname ?? account.displayName}</span>
              <span className="text-xs text-muted">TikTok · {privacyLabel ? `Who can view: ${privacyLabel}` : "Who can view: not chosen"}</span>
            </span>
            <span
              className={cx(
                "inline-flex items-center gap-1 text-xs font-semibold",
                checklist.length ? "text-err" : "text-ok",
              )}
            >
              {checklist.length ? <CircleAlert size={16} aria-hidden /> : <CircleCheck size={16} aria-hidden />}
              {checklist.length ? "Not ready" : "Ready"}
            </span>
          </div>
          <div className="text-[13px] text-pretty [overflow-wrap:anywhere]">
            {caption ? (caption.length > 180 ? `${caption.slice(0, 180)}…` : caption) : <span className="text-muted">(no caption)</span>}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <Info size={13} aria-hidden />
            May post as private until TikTok approves Vywal.
          </div>
        </div>
      )}

      {checklist.length > 0 ? (
        <div className="border border-divider">
          <div className="border-b border-divider px-3 py-2 text-[11px] tracking-[0.08em] text-muted uppercase">
            Open issues · {checklist.length}
          </div>
          <ul>
            {checklist.map((item) => (
              <li key={item} className="flex min-h-11 items-center gap-2 border-b border-hairline px-3 py-2 text-[13px] last:border-b-0">
                <CircleAlert size={16} aria-hidden className="shrink-0 text-err" />
                <span className="text-pretty">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {submitError ? (
        <Alert
          tone="danger"
          title="Publishing didn't start."
          action={
            submitError.errorType === "AUTH_EXPIRED" ? (
              <ConnectButton variant="secondary" label="Reconnect" reconnectHandle={account?.displayName ?? "TikTok"} className="min-h-9 bg-background text-sm" />
            ) : null
          }
        >
          {submitError.message} Nothing was posted, and everything you wrote is still here.
        </Alert>
      ) : null}

      {/* (f) Consent, directly above Publish: required before Publish turns on */}
      {view ? (
        <Checkbox
          id="tiktok-consent"
          checked={values.userConsented}
          onChange={(checked) => set({ userConsented: checked })}
          label={
            <span className="font-normal">
              {view.consent.text}{" "}
              {view.consent.links.map((l, i) => (
                <span key={l.href}>
                  {i > 0 ? " · " : ""}
                  <a href={l.href} target="_blank" rel="noreferrer" className="text-accent-700 underline">
                    {l.label}
                  </a>
                </span>
              ))}
            </span>
          }
        />
      ) : null}
      <Button type="button" onClick={publish} disabled={!canPublish} className="min-h-[52px] w-full text-[17px]">
        {submitting ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : null}
        {submitting ? "Starting…" : account ? "Publish to 1 account" : "Publish"}
      </Button>
      <div className={cx("flex items-start gap-1.5 text-[13px]", checklist.length ? "text-err" : "text-muted")}>
        {checklist.length ? <CircleAlert size={15} aria-hidden className="mt-0.5 shrink-0" /> : <Info size={15} aria-hidden className="mt-0.5 shrink-0" />}
        <span className="text-pretty">
          {checklist.length
            ? `Fix ${checklist.length} issue${checklist.length > 1 ? "s" : ""} to publish.`
            : "Each account posts separately. If one fails, the others still go out."}
        </span>
      </div>
    </Card>
  );

  return (
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start">
      <div className="contents md:flex md:min-w-0 md:flex-col md:gap-6">
        {accountsSection}
        {sharedSection}
        {platformSection}
      </div>
      <div className="contents md:sticky md:top-4 md:flex md:min-w-0 md:flex-col md:gap-6">
        {videoSection}
        {summarySection}
      </div>
    </div>
  );
}
