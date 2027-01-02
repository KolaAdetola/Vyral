/**
 * /admin/usage: what Vywal is holding and how much of the Free plan people use. Videos, storage,
 * average file size, workspaces, the Free-plan posts-this-month spread, and connected accounts.
 */
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminPageHeader, bytes, int, MeterList, one, Panel, platformName, Stat, Stats, type SearchParams } from "@/components/admin/kit";
import { Skeleton } from "@/components/ui";
import { adminStats, parseRange, rangeText } from "@/lib/admin-data";

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const range = parseRange(one((await searchParams).range));
  const s = await adminStats(range);
  const u = s.usage;
  const a = s.accounts;
  const b = u.postsThisMonth;
  const half = Math.floor(b.limit / 2);
  const freeTotal = b.zero + b.low + b.high + b.atLimit;
  const connected = (p: string) => a.connected.find((c) => c.platform === p)?.count ?? 0;
  return (
    <>
      <AdminPageHeader
        title="Usage"
        path="/admin/usage"
        range={range}
        description={`Videos uploaded in ${rangeText(range)}. Storage, workspaces, plan use and accounts are as of now.`}
      />
      <Stats>
        <Stat label="Videos uploaded" value={int(u.videos)} />
        <Stat label="Storage used" value={bytes(u.storageBytes)} hint="All videos kept" />
        <Stat label="Average file size" value={bytes(u.avgFileBytes)} />
        <Stat label="Workspaces" value={int(u.workspaces)} />
      </Stats>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Free plan posts this month">
          <MeterList
            label={`Free workspaces by posts used this month, out of ${b.limit}`}
            empty="No Free-plan workspaces yet."
            rows={[
              { name: "0 posts", value: b.zero, of: freeTotal, figure: int(b.zero) },
              { name: `1–${half} posts`, value: b.low, of: freeTotal, figure: int(b.low) },
              { name: `${half + 1}–${b.limit - 1} posts`, value: b.high, of: freeTotal, figure: int(b.high) },
              { name: `${b.limit} of ${b.limit}`, value: b.atLimit, of: freeTotal, figure: int(b.atLimit) },
            ].filter(() => freeTotal > 0)}
          />
          <p className="text-xs text-muted">Free-plan workspaces, by posts used since the 1st (Lagos time).</p>
        </Panel>
        <Panel title="Accounts">
          <Stats>
            <Stat label={`${platformName("TIKTOK")} connected`} value={int(connected("TIKTOK"))} />
            <Stat label={`${platformName("YOUTUBE")} connected`} value={int(connected("YOUTUBE"))} />
            <Stat label="Disconnected or expired" value={int(a.disconnectedOrExpired)} hint="Need reconnecting" />
          </Stats>
        </Panel>
      </div>
    </>
  );
}

export default function AdminUsagePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[96px]" />
          <Skeleton className="h-[240px]" />
        </>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
