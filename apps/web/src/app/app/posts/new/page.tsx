import type { Metadata } from "next";
import { Suspense } from "react";
import { prisma, workspaceDb } from "@vywal/db";
import { getWorkspaceUsage } from "@/lib/billing";
import { getCurrentContext } from "@/lib/context";
import { loadHashtags } from "@/lib/hashtag-store";
import { fmtDate, fmtSize } from "@/lib/format";
import { stripExtension } from "@/lib/library-view";
import { Composer } from "@/components/composer";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "New post · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Reads the session and workspace data, so it streams in behind Suspense. */
async function ComposerLoader({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([getCurrentContext(), searchParams]);
  const db = workspaceDb(ctx.workspaceId);
  const [videos, accounts, workspace, everUploaded, usage, hashtagData] = await Promise.all([
    db.video.findMany({
      where: { status: "READY" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, fileName: true, durationSec: true, sizeBytes: true, createdAt: true },
    }),
    db.socialAccount.findMany({
      where: { platform: { in: ["YOUTUBE", "TIKTOK"] }, status: { not: "DISCONNECTED" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, platform: true, displayName: true, avatarUrl: true, status: true },
    }),
    // Workspace is not a tenant table; the id comes from the verified context.
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
    db.video.count({ take: 1 }),
    getWorkspaceUsage(ctx),
    loadHashtags(db),
  ]);
  return (
    <Composer
      workspaceId={ctx.workspaceId}
      userId={ctx.userId}
      usage={{ used: usage.used, limit: usage.limit }}
      billingEnabled={usage.billingEnabled}
      hashtagSets={hashtagData.sets}
      recentHashtags={hashtagData.recent}
      workspaceName={workspace?.name ?? "Workspace"}
      initialVideoId={typeof params.video === "string" ? params.video : undefined}
      firstUpload={everUploaded === 0}
      videos={videos.map((v) => ({
        id: v.id,
        durationSec: v.durationSec ?? 0,
        label: v.fileName ? stripExtension(v.fileName) : `Video from ${fmtDate(v.createdAt)}`,
        sizeText: v.sizeBytes ? fmtSize(Number(v.sizeBytes)) : undefined,
      }))}
      accounts={accounts.map((a) => ({ ...a, platform: a.platform as "YOUTUBE" | "TIKTOK" }))}
      // Same flag the worker reads: until the YouTube API audit passes, uploads are private.
      youtubePrivateOnly={process.env.YOUTUBE_AUDIT_PASSED !== "true"}
      // Until TikTok audits Vywal, it only accepts private posts (docs/TIKTOK.md).
      tiktokPrivateOnly={process.env.TIKTOK_AUDIT_PASSED !== "true"}
    />
  );
}

/** The design's composer loading state. */
function ComposerSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading composer" className="flex flex-col gap-4">
      <Skeleton className="h-11 w-24" />
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-[84px]" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      <Skeleton className="h-[130px]" />
      <Skeleton className="h-[180px]" />
    </div>
  );
}

export default function NewPostPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<ComposerSkeleton />}>
      <ComposerLoader searchParams={searchParams} />
    </Suspense>
  );
}
