import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Film, Upload } from "lucide-react";
import { workspaceDb, type VideoStatus } from "@vywal/db";
import { getCurrentContext } from "@/lib/context";
import { fmtDate, fmtDuration, fmtSize } from "@/lib/format";
import { Badge, buttonClass, Corners, EmptyState, PageHeader, Skeleton, type Tone } from "@/components/ui";

export const metadata: Metadata = { title: "Library · Vywal" };

const STATUS: Partial<Record<VideoStatus, { label: string; tone: Tone }>> = {
  READY: { label: "Ready", tone: "accent" },
  UPLOADING: { label: "Uploading", tone: "warn" },
  FAILED: { label: "Upload failed", tone: "err" },
};

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4";

/** design/source/app.dc.html "Library": the workspace's videos, newest first. */
async function VideoGrid() {
  const ctx = await getCurrentContext();
  const videos = await workspaceDb(ctx.workspaceId).video.findMany({
    where: { status: { not: "DELETED" } },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { id: true, status: true, durationSec: true, sizeBytes: true, createdAt: true },
  });

  if (videos.length === 0) {
    return (
      <EmptyState
        icon={Film}
        title="No videos yet"
        action={
          <Link href="/app/posts/new" className={buttonClass("primary")}>
            <Corners />
            Upload video
          </Link>
        }
      >
        Upload a short video, up to 60 seconds, and post it to YouTube and TikTok in one go.
      </EmptyState>
    );
  }

  return (
    <>
      <p className="-mt-4 text-sm text-muted">
        {videos.length} video{videos.length === 1 ? "" : "s"}
      </p>
      <ul className={GRID}>
        {videos.map((v) => {
          const st = STATUS[v.status] ?? STATUS.READY!;
          const ready = v.status === "READY";
          const thumb = (
            <span className="relative block aspect-3/4 bg-[repeating-linear-gradient(135deg,var(--color-surface)_0_6px,var(--color-hairline)_6px_12px)]">
              {v.durationSec ? (
                <span className="absolute right-1.5 bottom-1.5 bg-black/72 px-1.5 py-0.5 text-xs text-white">
                  {fmtDuration(v.durationSec)}
                </span>
              ) : null}
            </span>
          );
          return (
            <li key={v.id} className="flex flex-col border border-divider">
              {ready ? (
                <Link href={`/app/posts/new?video=${v.id}`} aria-label={`Post the video from ${fmtDate(v.createdAt)}`}>
                  {thumb}
                </Link>
              ) : (
                thumb
              )}
              <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                <div className="text-sm leading-snug font-medium">Video from {fmtDate(v.createdAt)}</div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5">
                  <Badge tone={st.tone} className="px-1.5 py-0.5">
                    {st.label}
                  </Badge>
                  {v.sizeBytes ? <span className="text-xs text-muted">{fmtSize(Number(v.sizeBytes))}</span> : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function GridSkeleton() {
  return (
    <div className={GRID} aria-busy="true" aria-label="Loading videos">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="border border-divider">
          <Skeleton className="aspect-3/4" />
          <div className="flex flex-col gap-2 p-2.5">
            <Skeleton className="h-3 w-[85%]" />
            <Skeleton className="h-2.5 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <>
      <PageHeader
        title="Library"
        action={
          <Link href="/app/posts/new" className={buttonClass("secondary", "hidden md:inline-flex")}>
            <Upload size={18} aria-hidden />
            Upload video
          </Link>
        }
      />
      <Suspense fallback={<GridSkeleton />}>
        <VideoGrid />
      </Suspense>
    </>
  );
}
