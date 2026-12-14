"use client";

/**
 * After Publish: the design's post detail card for each account (status tag, Queued → Posting →
 * Published progress, and on failure what went wrong and what to do). Polls every 3 seconds.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChartLine, CircleAlert, CircleCheck, Clock, ExternalLink, LoaderCircle, WifiOff, type LucideIcon } from "lucide-react";
import { failureCopy, platformName, postSummary, progressSteps, statusTag, type StatusTone, type TargetState } from "@/lib/post-view";
import { ConnectButton } from "@/components/account-actions";
import { RetryButton } from "@/components/post-actions";
import { fmtCount } from "@/lib/stats-view";
import { Alert, Avatar, Badge, Card, Skeleton, buttonClass, cx } from "@/components/ui";

export interface TargetView extends TargetState {
  id: string;
  errorMessage: string | null;
  externalPostUrl: string | null;
  socialAccount: { platform: string; displayName: string; avatarUrl?: string | null; status?: string };
}

const POLL_MS = 3_000;

const TAG_ICON: Record<StatusTone, LucideIcon> = {
  neutral: Clock,
  accent: LoaderCircle,
  ok: CircleCheck,
  err: CircleAlert,
};
const SUMMARY_TONE = { ok: "text-ok", err: "text-err", accent: "text-accent-700" } as const;

export function PostStatus({ postId, onNewPost }: { postId: string; onNewPost: () => void }) {
  const [targets, setTargets] = useState<TargetView[] | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/posts/${postId}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { targets: TargetView[] };
          setTargets(data.targets);
          setOffline(false);
          if (data.targets.every((t) => t.status === "PUBLISHED" || t.status === "FAILED")) stop = true;
        }
      } catch {
        setOffline(true); // keep trying: slow or dropped connections are normal on mobile
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [postId]);

  const done = targets?.every((t) => t.status === "PUBLISHED" || t.status === "FAILED");
  const summary = targets ? postSummary(targets) : null;

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite" className="text-sm text-muted">
        {summary ? <span className={cx("font-medium", SUMMARY_TONE[summary.tone])}>{summary.text}</span> : "Publishing started…"}
        {" · "}You can leave this page; status keeps updating.
      </div>
      {offline ? (
        <Alert tone="warning" icon={WifiOff}>
          Connection lost. Still checking…
        </Alert>
      ) : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5">
        {!targets ? (
          <Card aria-busy="true" aria-label="Loading post status">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-10" />
          </Card>
        ) : (
          targets.map((t) => <TargetCard key={t.id} t={t} />)
        )}
      </div>

      {done ? (
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={onNewPost} className={buttonClass("primary")}>
            Create another post
          </button>
          <Link href="/app" className={buttonClass("secondary")}>
            Back to library
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** One account's card: status, progress, what went wrong, and the live link. Also used by post detail. */
export function TargetCard({
  t,
  postId,
  canRetry = false,
  views,
  caption,
}: {
  t: TargetView;
  /** On post detail: links to Stats, and offers Retry when `canRetry`. */
  postId?: string;
  canRetry?: boolean;
  /** Latest views, linking to Stats. */
  views?: number | null;
  caption?: { source: string; text: string };
}) {
  const tag = statusTag(t);
  const platform = t.socialAccount.platform;
  const name = platformName(platform);
  const known = platform === "YOUTUBE" || platform === "TIKTOK";
  const steps = progressSteps(t, platform);
  const failure = t.status === "FAILED" ? failureCopy(t.errorType, platform) : null;
  const Icon = TAG_ICON[tag.tone];

  return (
    <Card>
      <div className="flex items-center gap-2.5">
        <Avatar src={t.socialAccount.avatarUrl} name={t.socialAccount.displayName} size={32} platform={known ? platform : undefined} />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="font-semibold">{name}</span>
          <span className="truncate text-[13px] text-muted">{t.socialAccount.displayName}</span>
        </span>
        <Badge tone={tag.tone} icon={Icon} spin={tag.tone === "accent"} className="px-2.5 py-1 text-[13px]">
          {tag.label}
        </Badge>
      </div>

      <ol aria-label="Progress" className="grid grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.label} className="flex flex-col gap-1.5">
            <span className="flex items-center">
              <span
                aria-hidden
                className={cx(
                  "size-3 shrink-0",
                  s.state === "failed" ? "bg-err" : s.state === "waiting" ? "bg-divider" : i === 2 ? "bg-ok" : "bg-accent",
                )}
              />
              {i < 2 ? (
                <span aria-hidden className={cx("h-0.5 flex-1", steps[i + 1]!.state === "waiting" ? "bg-divider" : "bg-accent")} />
              ) : null}
            </span>
            <span className={cx("text-[13px] leading-tight", s.state === "waiting" ? "text-muted" : "text-foreground")}>
              {s.label}
              <br />
              <span className="text-xs text-muted">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>

      {failure ? (
        <div role="alert" className="flex flex-col gap-2 bg-err-bg p-3.5">
          <div className="flex items-center gap-2 font-semibold text-err">
            <CircleAlert size={18} aria-hidden />
            {failure.title}
          </div>
          {t.errorMessage ? <p className="text-sm text-pretty">{t.errorMessage}</p> : null}
          <p className="text-sm font-medium text-pretty">{failure.todo}</p>
          {failure.reconnect && known ? (
            <div className="mt-1">
              <ConnectButton label={`Reconnect ${name}`} reconnectHandle={t.socialAccount.displayName} platform={platform} />
            </div>
          ) : null}
          {postId && canRetry && !failure.reconnect && t.socialAccount.status !== "EXPIRED" && t.socialAccount.status !== "REVOKED" ? (
            <div className="mt-1">
              <RetryButton postId={postId} targetId={t.id} variant="primary" />
            </div>
          ) : null}
          {postId && canRetry && failure.reconnect ? <span className="text-[13px] text-muted">Retry turns on after you reconnect.</span> : null}
        </div>
      ) : null}

      {t.status === "QUEUED" && t.errorMessage ? <p className="text-[13px] text-muted">{t.errorMessage}</p> : null}

      {t.status === "PUBLISHED" ? (
        <div className="flex flex-col gap-2">
          {t.externalPostUrl ? (
            <a href={t.externalPostUrl} target="_blank" rel="noreferrer" className={buttonClass("secondary", "self-start")}>
              <ExternalLink size={16} aria-hidden />
              View on {name}
            </a>
          ) : null}
          {views !== undefined && postId ? (
            <Link href={`/app/stats?post=${postId}`} className={buttonClass("ghost", "-ml-1.5 self-start")}>
              <ChartLine size={16} aria-hidden />
              {views === null ? "No numbers yet" : `${fmtCount(views)} views`}
            </Link>
          ) : null}
          <p className="text-[13px] text-muted">
            {platform === "YOUTUBE"
              ? "YouTube may take a few minutes to finish processing it."
              : `It may take a few minutes to appear on your ${name} profile.`}
          </p>
        </div>
      ) : null}

      {caption ? (
        <div className="flex flex-col gap-1 border-t border-divider pt-3 text-sm">
          <div className="text-xs text-muted">{caption.source}</div>
          <div className="text-pretty [overflow-wrap:anywhere]">{caption.text || <span className="text-muted">(no caption)</span>}</div>
        </div>
      ) : null}
    </Card>
  );
}
