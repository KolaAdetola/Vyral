import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChartLine, ExternalLink, Eye, Heart, Info, MessageCircle, Share2, type LucideIcon } from "lucide-react";
import { getCurrentContext, hasRole } from "@/lib/context";
import { defaultStatsPostId, getPostStats, getStatsPostRow, listStatsPosts } from "@/lib/post-list";
import { platformName } from "@/lib/post-view";
import {
  METRIC_KEYS,
  TIKTOK_DELETED_NOTE,
  checkedLine,
  deltaToday,
  fmtCount,
  fmtWhen,
  lastChecked,
  noStatsReason,
  sparkPoints,
  statsTotals,
  whenInSentence,
  type MetricKey,
} from "@/lib/stats-view";
import { RefreshStatsButton } from "@/components/post-actions";
import { StatsPostPicker } from "@/components/stats-post-picker";
import { Avatar, EmptyState, PageHeader, PlatformMark, Skeleton, buttonClass, type PlatformKey } from "@/components/ui";

export const metadata: Metadata = { title: "Stats · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const CARDS: Record<MetricKey, { label: string; icon: LucideIcon }> = {
  views: { label: "Views", icon: Eye },
  likes: { label: "Likes", icon: Heart },
  comments: { label: "Comments", icon: MessageCircle },
  shares: { label: "Shares", icon: Share2 },
};

/**
 * design/source/app.dc.html "Stats": one post at a time, totals, then each account's numbers. The
 * post is picked in a combobox (the design's row of cards didn't scale past a few posts).
 */
async function StatsBody({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([getCurrentContext(), searchParams]);
  const showRemoved = params.removed === "1";
  const requested = typeof params.post === "string" ? params.post : null;
  const now = new Date();

  // ?post=id when it is this workspace's, else the newest post with numbers.
  let picked = requested ? await getStatsPostRow(ctx, requested) : null;
  if (!picked) {
    const id = (await defaultStatsPostId(ctx)) ?? (showRemoved ? (await listStatsPosts(ctx, { includeRemoved: true }, 1)).items[0]?.id : null);
    picked = id ? await getStatsPostRow(ctx, id) : null;
  }

  if (!picked) {
    const hasRemoved = !showRemoved && (await listStatsPosts(ctx, { includeRemoved: true }, 1)).items.length > 0;
    return (
      <>
        <PageHeader title="Stats" description="Views, likes, comments and shares for each post." />
        <EmptyState
          icon={ChartLine}
          title="No stats yet"
          action={
            hasRemoved ? (
              <Link href="/app/stats?removed=1" className={buttonClass("secondary")}>
                Show removed posts
              </Link>
            ) : undefined
          }
        >
          {hasRemoved ? "Every post here was removed from Vywal." : "Numbers appear about an hour after a post goes live."}
        </EmptyState>
      </>
    );
  }

  const [targets, firstPage] = await Promise.all([
    getPostStats(ctx, picked.id),
    listStatsPosts(ctx, { includeRemoved: showRemoved }),
  ]);
  const checked = lastChecked(targets);
  const totals = statsTotals(targets);

  return (
    <>
      <PageHeader
        title="Stats"
        description={checkedLine(checked, now)}
        action={picked.archived ? undefined : <RefreshStatsButton postId={picked.id} checkedAt={checked?.toISOString() ?? null} />}
      />

      <StatsPostPicker
        selected={picked}
        selectedWhen={fmtWhen(new Date(picked.createdAt), now)}
        initial={firstPage}
        showRemoved={showRemoved}
        canEdit={hasRole(ctx, "EDITOR")}
      />

      {picked.archived ? (
        <p className="flex items-start gap-2 text-sm text-muted">
          <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
          This post was removed from Vywal, so it isn&apos;t in Posts or Library and isn&apos;t checked any more. Restore it
          from the menu next to the post.
        </p>
      ) : null}

      {totals ? (
        <dl className="grid grid-cols-2 gap-px border border-divider bg-divider sm:grid-cols-4">
          {METRIC_KEYS.map((k) => (
            <div key={k} className="flex flex-col gap-0.5 bg-background p-3">
              <dt className="text-xs text-muted">{CARDS[k].label}</dt>
              <dd className="font-heading text-2xl font-semibold tabular-nums">{fmtCount(totals[k])}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {targets.map((t) => {
        const platform = t.socialAccount.platform as PlatformKey;
        const name = platformName(platform);
        const last = t.metrics.at(-1);
        const removed = t.removedOnPlatformAt;
        return (
          <section key={t.id} aria-label={`${name} · ${t.socialAccount.displayName}`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Avatar src={t.socialAccount.avatarUrl} name={t.socialAccount.displayName} size={32} platform={platform} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <PlatformMark platform={platform} size={16} />
                  {name}
                </span>
                <span className="truncate text-[13px] text-muted">{t.socialAccount.displayName}</span>
              </span>
              {removed ? (
                <span className="border border-divider px-2 py-1 text-[13px] text-muted">Removed on {name}</span>
              ) : t.externalPostUrl ? (
                <a href={t.externalPostUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost")}>
                  View post
                  <ExternalLink size={14} aria-hidden />
                </a>
              ) : null}
            </div>
            {removed ? (
              <p className="border border-dashed border-divider p-4 text-sm text-pretty text-muted">
                {name} no longer has this video (checked {whenInSentence(removed, now)}), so it isn&apos;t counted in the
                totals. If it comes back, its numbers will too.
              </p>
            ) : !last ? (
              <p className="border border-dashed border-divider p-4 text-sm text-muted">
                {noStatsReason(platform, t.externalPostId, t.publishedAt, now)}
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                {METRIC_KEYS.map((k) => {
                  const card = CARDS[k];
                  const Icon = card.icon;
                  // The YouTube Data API has no share count.
                  if (k === "shares" && platform === "YOUTUBE") {
                    return (
                      <div key={k} className="blueprint flex flex-col gap-1 p-3">
                        <div className="flex items-center gap-1.5 text-[13px] text-muted">
                          <Icon size={15} aria-hidden />
                          {card.label}
                        </div>
                        <div className="font-heading text-2xl font-semibold text-muted">–</div>
                        <div className="text-xs text-muted">YouTube doesn&apos;t share this</div>
                      </div>
                    );
                  }
                  const delta = deltaToday(t.metrics, k, t.publishedAt, now);
                  return (
                    <div key={k} className="blueprint flex flex-col gap-1 p-3">
                      <div className="flex items-center gap-1.5 text-[13px] text-muted">
                        <Icon size={15} aria-hidden />
                        {card.label}
                      </div>
                      <div className="font-heading text-2xl font-semibold tabular-nums">{fmtCount(last[k])}</div>
                      <svg viewBox="0 0 120 36" preserveAspectRatio="none" aria-hidden="true" className="h-9 w-full">
                        <polyline
                          points={sparkPoints(t.metrics.map((m) => m[k]))}
                          fill="none"
                          stroke="var(--color-accent)"
                          strokeWidth="1.5"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      <div className="text-xs text-muted">{delta === null ? " " : `+${fmtCount(delta)} today`}</div>
                    </div>
                  );
                })}
              </div>
            )}
            {platform === "TIKTOK" ? (
              <p className="flex items-start gap-2 text-[13px] text-muted">
                <Info size={15} aria-hidden className="mt-0.5 shrink-0" />
                {TIKTOK_DELETED_NOTE}
              </p>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

export default function StatsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading stats">
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-14" />
          <Skeleton className="h-20" />
          <Skeleton className="h-36" />
        </div>
      }
    >
      <StatsBody searchParams={searchParams} />
    </Suspense>
  );
}
