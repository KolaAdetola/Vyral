import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChartLine, ExternalLink, Eye, Heart, MessageCircle, Share2, type LucideIcon } from "lucide-react";
import { getCurrentContext } from "@/lib/context";
import { getPostStats, listPublishedPosts } from "@/lib/post-list";
import { platformName } from "@/lib/post-view";
import {
  METRIC_KEYS,
  deltaToday,
  fmtCount,
  fmtWhen,
  noStatsReason,
  postTitle,
  sparkPoints,
  type MetricKey,
} from "@/lib/stats-view";
import { RefreshStatsButton } from "@/components/post-actions";
import { Avatar, EmptyState, PageHeader, PlatformMark, Skeleton, buttonClass, cx, type PlatformKey } from "@/components/ui";

export const metadata: Metadata = { title: "Stats · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const CARDS: Record<MetricKey, { label: string; icon: LucideIcon }> = {
  views: { label: "Views", icon: Eye },
  likes: { label: "Likes", icon: Heart },
  comments: { label: "Comments", icon: MessageCircle },
  shares: { label: "Shares", icon: Share2 },
};

/** design/source/app.dc.html "Stats": one post at a time, totals, then each account's numbers. */
async function StatsBody({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([getCurrentContext(), searchParams]);
  const posts = await listPublishedPosts(ctx);
  const now = new Date();

  if (posts.length === 0) {
    return (
      <>
        <PageHeader title="Stats" description="Views, likes, comments and shares for each post." />
        <EmptyState icon={ChartLine} title="No stats yet">
          Numbers appear about an hour after a post goes live.
        </EmptyState>
      </>
    );
  }

  const picked = posts.find((p) => p.id === params.post) ?? posts[0]!;
  const targets = await getPostStats(ctx, picked.id);
  const latest = targets.map((t) => t.metrics.at(-1)).filter((m) => !!m);
  const updated = latest.reduce<Date | null>((a, m) => (!a || m.fetchedAt > a ? m.fetchedAt : a), null);
  const totals = METRIC_KEYS.map((k) => ({ key: k, value: latest.reduce((sum, m) => sum + m[k], 0) }));

  return (
    <>
      <PageHeader
        title="Stats"
        description={`${updated ? `Last updated ${fmtWhen(updated, now).toLowerCase()}.` : "Not checked yet."} Platforms can lag up to 48 hours.`}
        action={<RefreshStatsButton postId={picked.id} />}
      />

      <nav aria-label="Choose a post" className="flex gap-2 overflow-x-auto pb-1">
        {posts.map((p) => {
          const on = p.id === picked.id;
          return (
            <Link
              key={p.id}
              href={`/app/stats?post=${p.id}`}
              aria-current={on ? "page" : undefined}
              className={cx(
                "flex min-h-14 w-[220px] shrink-0 flex-col justify-center border px-3 py-2 leading-snug text-foreground no-underline",
                on ? "border-accent bg-accent/9" : "border-divider hover:bg-foreground/4",
              )}
            >
              <span className="truncate text-sm font-medium">{postTitle(p.sharedTitle, p.sharedCaption)}</span>
              <span className="text-xs text-muted">{fmtWhen(p.createdAt, now)}</span>
            </Link>
          );
        })}
      </nav>

      {latest.length > 0 ? (
        <dl className="grid grid-cols-2 gap-px border border-divider bg-divider sm:grid-cols-4">
          {totals.map((t) => (
            <div key={t.key} className="flex flex-col gap-0.5 bg-background p-3">
              <dt className="text-xs text-muted">{CARDS[t.key].label}</dt>
              <dd className="font-heading text-2xl font-semibold tabular-nums">{fmtCount(t.value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {targets.map((t) => {
        const platform = t.socialAccount.platform as PlatformKey;
        const name = platformName(platform);
        const last = t.metrics.at(-1);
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
              {t.externalPostUrl ? (
                <a href={t.externalPostUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost")}>
                  View post
                  <ExternalLink size={14} aria-hidden />
                </a>
              ) : null}
            </div>
            {!last ? (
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
