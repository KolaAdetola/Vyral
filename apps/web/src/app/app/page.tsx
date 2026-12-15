import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Film, Upload } from "lucide-react";
import { getCurrentContext, hasRole } from "@/lib/context";
import { listLibrary } from "@/lib/library";
import { LIBRARY_GRID } from "@/lib/library-view";
import { LibraryGrid } from "@/components/library-grid";
import { buttonClass, Corners, EmptyState, PageHeader, Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Library · Vywal" };

/** design/source/app.dc.html "Library": the workspace's videos, newest first. */
async function Library() {
  const ctx = await getCurrentContext();
  const items = await listLibrary(ctx);

  if (items.length === 0) {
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
        {items.length} video{items.length === 1 ? "" : "s"} · tap one to post it
      </p>
      <LibraryGrid items={items} canEdit={hasRole(ctx, "EDITOR")} />
    </>
  );
}

function GridSkeleton() {
  return (
    <div className={LIBRARY_GRID} aria-busy="true" aria-label="Loading videos">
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
        <Library />
      </Suspense>
    </>
  );
}
