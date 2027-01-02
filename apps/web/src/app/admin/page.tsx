/**
 * /admin: the Overview. One screen: six headline numbers, one chart with tabs, what needs
 * attention right now, and the latest sign-ups and posts. Everything else has its own page.
 */
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CircleAlert, CircleCheck, Download, TriangleAlert } from "lucide-react";
import type { AdminRange, AdminStats } from "@vywal/db";
import { ChartTabs } from "@/components/admin/chart-tabs";
import { AdminPageHeader, ago, int, one, Panel, platformName, Stat, Stats, when, type SearchParams } from "@/components/admin/kit";
import { buttonClass, cx, Skeleton } from "@/components/ui";
import { attentionItems, queueStatus } from "@/lib/admin-attention";
import { adminStats, parseRange, rangeHint, rangeText } from "@/lib/admin-data";

const POST_STATUS: Record<AdminStats["recentPosts"][number]["status"], string> = {
  PUBLISHED: "Published",
  FAILED: "Failed",
  PARTIAL: "Partly published",
  IN_PROGRESS: "In progress",
};

function Kpis({ s, range }: { s: AdminStats; range: AdminRange }) {
  const p = s.posts;
  const finished = p.published + p.failed;
  const rate = finished ? Math.round((p.published / finished) * 1000) / 10 : null;
  const ok = queueStatus(s) === "ok";
  const hint = rangeHint(range).toLowerCase();
  return (
    <Stats className="[&>div]:flex-[1_1_160px]">
      <Stat label="Total users" value={int(s.users.total)} hint={`+${int(s.users.newInRange)} in ${hint}`} />
      <Stat label="Active (7d)" value={int(s.users.active7d)} hint="Published or connected" />
      <Stat label="On the waitlist" value={int(s.waitlist.onListNow)} hint={`+${int(s.waitlist.joined)} joined in ${hint}`} />
      <Stat label="Posts published" value={int(p.published)} hint={`${int(p.failed)} failed in ${hint}`} />
      <Stat label="Publish success rate" value={rate === null ? "None yet" : `${rate}%`} hint="Published ÷ finished" />
      <Stat
        label="Queue status"
        value={
          <span className={cx("inline-flex items-center gap-1.5", ok ? "text-ok" : "text-err")}>
            {ok ? <CircleCheck size={22} aria-hidden /> : <TriangleAlert size={22} aria-hidden />}
            {ok ? "OK" : "Attention"}
          </span>
        }
        hint={
          s.health.available
            ? `${int(s.health.queued)} queued · heartbeat ${ago(s.health.lastHeartbeat, s.generatedAt).toLowerCase()}`
            : "Queue not found"
        }
      />
    </Stats>
  );
}

function NeedsAttention({ s, withRange }: { s: AdminStats; withRange: (h: string) => string }) {
  const items = attentionItems(s, withRange);
  return (
    <Panel title="Needs attention">
      {items.length ? (
        <ul className="flex flex-col">
          {items.map((i) => (
            <li key={i.key} className="flex gap-2.5 border-t border-hairline py-2.5 first:border-t-0 first:pt-0">
              {i.tone === "danger" ? (
                <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-err" />
              ) : (
                <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-warn" />
              )}
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-sm font-semibold">
                  <span className="sr-only">{i.tone === "danger" ? "Problem: " : "Warning: "}</span>
                  {i.title}
                </p>
                <p className="text-[13px] text-pretty text-muted">
                  {i.detail}{" "}
                  <Link href={i.href} className="text-accent-700 hover:text-accent">
                    Open {i.linkLabel}
                  </Link>
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-start gap-2.5 py-1">
          <CircleCheck size={20} aria-hidden className="mt-0.5 shrink-0 text-ok" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-semibold">All clear</p>
            <p className="text-[13px] text-muted">The worker is checking in, nothing is stuck and nothing failed in this range.</p>
          </div>
        </div>
      )}
    </Panel>
  );
}

function RecentActivity({ s, withRange }: { s: AdminStats; withRange: (h: string) => string }) {
  const signups = s.recentUsers.slice(0, 5);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Latest sign-ups"
        action={
          <Link href={withRange("/admin/users")} className="text-sm text-accent-700 hover:text-accent">
            All users
          </Link>
        }
      >
        {signups.length ? (
          <ul className="flex flex-col text-sm">
            {signups.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 border-t border-hairline py-2 first:border-t-0 first:pt-0">
                <span className="truncate font-mono text-[13px]">{u.maskedEmail}</span>
                <span className="shrink-0 text-[13px] text-muted">
                  {u.method === "google" ? "Google" : u.method === "email" ? "Email" : "Other"} · {when(u.signedUpAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No sign-ups yet.</p>
        )}
      </Panel>
      <Panel
        title="Latest posts"
        action={
          <Link href={withRange("/admin/posts")} className="text-sm text-accent-700 hover:text-accent">
            All posts
          </Link>
        }
      >
        {s.recentPosts.length ? (
          <ul className="flex flex-col text-sm">
            {s.recentPosts.map((p, n) => (
              <li key={n} className="flex items-center justify-between gap-3 border-t border-hairline py-2 first:border-t-0 first:pt-0">
                <span className="truncate">{p.platforms.length ? p.platforms.map(platformName).join(" + ") : "No platforms"}</span>
                <span className="shrink-0 text-[13px] text-muted">
                  {POST_STATUS[p.status]} · {when(p.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No posts yet.</p>
        )}
      </Panel>
    </div>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const range = parseRange(one((await searchParams).range));
  const s = await adminStats(range);
  const withRange = (href: string) => `${href}?range=${range}`;
  const text = rangeText(range);
  return (
    <>
      <AdminPageHeader
        title="Overview"
        path="/admin"
        range={range}
        description={`Across every workspace, ${text}. Numbers from ${when(s.generatedAt)}, refreshed every minute.`}
        actions={
          <a href={`/admin/export/daily?range=${range}`} className={buttonClass("secondary")} download>
            <Download size={16} aria-hidden />
            Daily numbers CSV
          </a>
        }
      />
      <Kpis s={s} range={range} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <Panel title="Trends">
          <ChartTabs
            tabs={[
              {
                key: "users",
                label: "New users",
                unit: "users",
                data: s.users.newPerDay,
                total: `${int(s.users.newInRange)} new users in ${text}`,
              },
              { key: "posts", label: "Posts", unit: "posts", data: s.posts.postsPerDay, total: `${int(s.posts.posts)} posts in ${text}` },
              {
                key: "waitlist",
                label: "Waitlist joins",
                unit: "joins",
                data: s.waitlist.joinsPerDay,
                total: `${int(s.waitlist.joined)} joins in ${text}`,
              },
            ]}
          />
        </Panel>
        <NeedsAttention s={s} withRange={withRange} />
      </div>
      <RecentActivity s={s} withRange={withRange} />
    </>
  );
}

function OverviewSkeleton() {
  return (
    <>
      <Skeleton className="h-[72px]" />
      <Skeleton className="h-[96px]" />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Skeleton className="h-[330px]" />
        <Skeleton className="h-[330px]" />
      </div>
      <Skeleton className="h-[220px]" />
    </>
  );
}

export default function AdminOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
