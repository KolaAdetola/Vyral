import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight, CircleAlert, CircleCheck, Clock, ExternalLink, LoaderCircle, Send, type LucideIcon } from "lucide-react";
import { getCurrentContext, hasRole } from "@/lib/context";
import { listPosts } from "@/lib/post-list";
import { failureCopy, platformName, postSummary, statusTag, type StatusTone } from "@/lib/post-view";
import { POST_FILTERS, fmtWhen, parseFilter, postCategory, postTitle } from "@/lib/stats-view";
import { ConnectButton } from "@/components/account-actions";
import { AutoRefresh, RetryButton } from "@/components/post-actions";
import { Badge, ButtonLink, EmptyState, PageHeader, PlatformMark, Skeleton, buttonClass, cx, type PlatformKey } from "@/components/ui";

export const metadata: Metadata = { title: "Posts · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TAG_ICON: Record<StatusTone, LucideIcon> = { neutral: Clock, accent: LoaderCircle, ok: CircleCheck, err: CircleAlert };
const SUMMARY_TONE = { ok: "text-ok", err: "text-err", accent: "text-accent-700" } as const;
const TITLE = "Posts";
const DESCRIPTION = "Status for every account you posted to. Updates automatically.";

/** design/source/app.dc.html "Posts": every post, newest first, with each account's status. */
async function PostList({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([getCurrentContext(), searchParams]);
  const canEdit = hasRole(ctx, "EDITOR");
  const posts = await listPosts(ctx);
  const now = new Date();
  const filter = parseFilter(params.filter);
  const withCat = posts.map((p) => ({ ...p, cat: postCategory(p.targets.map((t) => t.status)) }));
  const shown = withCat.filter((p) => filter === "all" || p.cat === filter);

  if (posts.length === 0) {
    return (
      <EmptyState icon={Send} title="No posts yet" action={<ButtonLink href="/app/posts/new">Create a post</ButtonLink>}>
        When you publish a video, its status on each platform shows up here.
      </EmptyState>
    );
  }

  return (
    <>
      <AutoRefresh active={withCat.some((p) => p.cat === "progress")} />
      <nav aria-label="Filter posts" className="flex flex-wrap gap-2">
        {POST_FILTERS.map(([key, label]) => {
          const on = key === filter;
          const count = key === "all" ? posts.length : withCat.filter((p) => p.cat === key).length;
          return (
            <Link
              key={key}
              href={key === "all" ? "/app/posts" : `/app/posts?filter=${key}`}
              aria-current={on ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center gap-2 border px-3 text-sm no-underline",
                on ? "border-accent bg-accent font-semibold text-background" : "border-divider text-foreground hover:bg-foreground/4",
              )}
            >
              {label}
              <span className={cx("text-xs tabular-nums", on ? "" : "text-muted")}>{count}</span>
            </Link>
          );
        })}
      </nav>

      {shown.length === 0 ? <p className="text-muted">No posts in this filter.</p> : null}

      <ul className="flex flex-col gap-4">
        {shown.map((p) => {
          const summary = postSummary(p.targets);
          return (
            <li key={p.id} className="blueprint flex flex-col">
              <Link href={`/app/posts/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 text-foreground no-underline hover:bg-foreground/4">
                <span className="flex min-w-0 flex-1 flex-col leading-snug">
                  <span className="truncate font-semibold">{postTitle(p.sharedTitle, p.sharedCaption)}</span>
                  <span className="text-[13px] text-muted">
                    {fmtWhen(p.createdAt, now)} · <span className={SUMMARY_TONE[summary.tone]}>{summary.text}</span>
                  </span>
                </span>
                <ChevronRight size={20} aria-hidden className="shrink-0 text-muted" />
              </Link>
              <ul className="border-t border-divider">
                {p.targets.map((t) => {
                  const tag = statusTag(t);
                  const Icon = TAG_ICON[tag.tone];
                  const platform = t.socialAccount.platform as PlatformKey;
                  const name = platformName(platform);
                  const failed = t.status === "FAILED";
                  const needsReconnect = failed && t.socialAccount.status !== "ACTIVE";
                  return (
                    <li key={t.id} className="flex flex-col gap-1 border-b border-hairline px-4 py-2.5 last:border-b-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <PlatformMark platform={platform} size={18} />
                        <span className="min-w-0 flex-1 truncate text-sm">{t.socialAccount.displayName}</span>
                        <Badge tone={tag.tone} icon={Icon} spin={tag.tone === "accent"}>
                          {tag.label}
                        </Badge>
                        {t.status === "PUBLISHED" && t.externalPostUrl ? (
                          <a
                            href={t.externalPostUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`View on ${name}`}
                            className={buttonClass("ghost", "min-h-10 px-2.5")}
                          >
                            <ExternalLink size={16} aria-hidden />
                          </a>
                        ) : null}
                        {canEdit && failed && !needsReconnect ? <RetryButton postId={p.id} targetId={t.id} /> : null}
                        {canEdit && needsReconnect && (platform === "YOUTUBE" || platform === "TIKTOK") ? (
                          <ConnectButton
                            variant="secondary"
                            label="Reconnect"
                            reconnectHandle={t.socialAccount.displayName}
                            platform={platform}
                            className="min-h-10"
                          />
                        ) : null}
                      </div>
                      {failed ? (
                        <span className="text-[13px] text-err">
                          {failureCopy(t.errorType, platform).title.replace(/^Couldn't post: /, "")}. Open the post for what to do.
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function PostsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading posts">
            <Skeleton className="h-11 w-72" />
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        }
      >
        <PostList searchParams={searchParams} />
      </Suspense>
    </>
  );
}
