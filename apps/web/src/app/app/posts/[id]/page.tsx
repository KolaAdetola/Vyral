import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { getCurrentContext, hasRole } from "@/lib/context";
import { getPostDetail } from "@/lib/post-list";
import { postSummary } from "@/lib/post-view";
import { fmtWhen, postTitle } from "@/lib/stats-view";
import { AutoRefresh } from "@/components/post-actions";
import { TargetCard } from "@/components/post-status";
import { Skeleton, buttonClass, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Post · Vywal" };

type Params = Promise<{ id: string }>;
const SUMMARY_TONE = { ok: "text-ok", err: "text-err", accent: "text-accent-700" } as const;

/** design/source/app.dc.html post detail: each account's progress, what went wrong, the live link. */
async function Detail({ params }: { params: Params }) {
  const [ctx, { id }] = await Promise.all([getCurrentContext(), params]);
  const post = await getPostDetail(ctx, id);
  if (!post) return <p className="text-muted">This post doesn&apos;t exist in this workspace.</p>;

  const canEdit = hasRole(ctx, "EDITOR");
  const summary = postSummary(post.targets);
  const inProgress = post.targets.some((t) => t.status === "QUEUED" || t.status === "POSTING");
  return (
    <>
      <AutoRefresh active={inProgress} />
      <div>
        <h1 className="[overflow-wrap:anywhere]">{postTitle(post.sharedTitle, post.sharedCaption)}</h1>
        <div className="text-sm text-muted">
          {fmtWhen(post.createdAt, new Date())} · <span className={cx("font-medium", SUMMARY_TONE[summary.tone])}>{summary.text}</span>
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5">
        {post.targets.map((t) => (
          <TargetCard
            key={t.id}
            t={t}
            postId={post.id}
            canRetry={canEdit}
            views={t.status === "PUBLISHED" ? (t.metrics[0]?.views ?? null) : undefined}
            caption={{
              source: t.captionOverride !== null ? "Custom caption" : "Shared caption",
              text: t.captionOverride ?? post.sharedCaption ?? "",
            }}
          />
        ))}
      </div>
    </>
  );
}

export default function PostDetailPage({ params }: { params: Params }) {
  return (
    <>
      <Link href="/app/posts" className={buttonClass("ghost", "-ml-1.5 self-start text-foreground")}>
        <ArrowLeft size={18} aria-hidden />
        Posts
      </Link>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading post">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-48" />
          </div>
        }
      >
        <Detail params={params} />
      </Suspense>
    </>
  );
}
