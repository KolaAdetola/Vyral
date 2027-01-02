/**
 * /admin/posts: how publishing went in the range. Post and target counts, posts per day, success
 * rate by platform, the most common error codes, and the average time from Publish to published.
 * Counts and codes only: never a title, caption or file name.
 */
import { connection } from "next/server";
import { Suspense } from "react";
import { CircleCheck, CircleX, LoaderCircle } from "lucide-react";
import { LineChart } from "@/components/admin/line-chart";
import {
  AdminPageHeader,
  duration,
  int,
  MeterList,
  one,
  Panel,
  platformName,
  Stat,
  Stats,
  Table,
  td,
  tr,
  type SearchParams,
} from "@/components/admin/kit";
import { cx, Skeleton } from "@/components/ui";
import { adminStats, parseRange, rangeText } from "@/lib/admin-data";

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const range = parseRange(one((await searchParams).range));
  const s = await adminStats(range);
  const p = s.posts;
  return (
    <>
      <AdminPageHeader
        title="Posts"
        path="/admin/posts"
        range={range}
        description={`Created in ${rangeText(range)}. A post has one target per platform it goes to.`}
      />
      <Stats>
        <Stat label="Posts" value={int(p.posts)} />
        <Stat label="Post targets" value={int(p.targets)} />
        <Stat label="Published" value={int(p.published)} icon={CircleCheck} iconClass="text-ok" />
        <Stat label="Failed" value={int(p.failed)} icon={CircleX} iconClass="text-err" />
        <Stat label="In progress" value={int(p.inProgress)} icon={LoaderCircle} iconClass="text-muted" hint="Queued or posting" />
        <Stat label="Publish to published" value={duration(p.avgSecondsToPublish)} hint="Average time" />
      </Stats>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <Panel title="Posts per day">
          <LineChart data={p.postsPerDay} label="Posts per day" unit="posts" />
        </Panel>
        <Panel title="Success rate by platform">
          <MeterList
            label="Published share of finished targets, by platform"
            empty="No finished targets in this range."
            rows={p.perPlatform
              .filter((r) => r.published + r.failed > 0)
              .map((r) => ({ name: platformName(r.platform), value: r.published, of: r.published + r.failed, figure: `${r.successPct}%` }))}
          />
          <p className="text-xs text-muted">Published ÷ (published + failed) targets.</p>
        </Panel>
      </div>
      <section aria-labelledby="top-errors" className="flex flex-col gap-3">
        <h2 id="top-errors" className="text-[22px]">
          Top errors
        </h2>
        {p.topErrors.length ? (
          <Table
            caption="Most common error codes on failed targets"
            minWidth={320}
            columns={[{ label: "Error code" }, { label: "Failed targets", align: "right" }]}
          >
            {p.topErrors.map((e) => (
              <tr key={e.code} className={tr}>
                <td className={cx(td, "font-mono text-[13px] break-all")}>{e.code}</td>
                <td className={cx(td, "text-right tabular-nums")}>{int(e.count)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="border border-divider p-4 text-sm text-muted">No failed targets in this range.</p>
        )}
      </section>
    </>
  );
}

export default function AdminPostsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[96px]" />
          <Skeleton className="h-[320px]" />
        </>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
