import type { Metadata } from "next";
import { Suspense } from "react";
import { workspaceDb } from "@vywal/db";
import { getCurrentContext } from "@/lib/context";
import { Composer } from "@/components/composer";
import { Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "New post · Vywal" };

const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Reads the session and workspace data, so it streams in behind Suspense. */
async function ComposerLoader() {
  const ctx = await getCurrentContext();
  const db = workspaceDb(ctx.workspaceId);
  const [videos, accounts] = await Promise.all([
    db.video.findMany({
      where: { status: "READY" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, durationSec: true, createdAt: true },
    }),
    db.socialAccount.findMany({
      where: { platform: "TIKTOK", status: { not: "DISCONNECTED" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, displayName: true, status: true },
    }),
  ]);
  return (
    <Composer
      videos={videos.map((v) => ({
        id: v.id,
        durationSec: v.durationSec ?? 0,
        label: `Video from ${fmtDate(v.createdAt)} (${fmtDuration(v.durationSec ?? 0)})`,
      }))}
      accounts={accounts}
    />
  );
}

export default function NewPostPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">New post</h1>
      <Suspense
        fallback={
          <div className="py-10">
            <Spinner label="Loading the composer" />
          </div>
        }
      >
        <ComposerLoader />
      </Suspense>
    </>
  );
}
