/**
 * /admin/users: sign-up numbers, new users per day, how people signed up and whether they've
 * verified, and every user in a searchable, paged table. Emails are masked; each reveal is logged.
 */
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { LineChart } from "@/components/admin/line-chart";
import {
  AdminPageHeader,
  day,
  int,
  MeterList,
  one,
  Panel,
  Stat,
  Stats,
  Table,
  td,
  titleCase,
  tr,
  type SearchParams,
} from "@/components/admin/kit";
import { buttonClass, cx, Input, Skeleton } from "@/components/ui";
import { adminStats, adminUsers, parseRange, rangeHint, rangeText } from "@/lib/admin-data";
import { RevealEmail } from "../reveal-email";

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const range = parseRange(one(params.range));
  const q = (one(params.q) ?? "").trim().slice(0, 100);
  const page = Number(one(params.page) ?? "1") || 1;
  const [s, list] = await Promise.all([adminStats(range), adminUsers(q, page)]);
  const u = s.users;
  const methodTotal = u.byMethod.google + u.byMethod.emailPassword + u.byMethod.other;
  const verifyTotal = u.verified + u.unverified;
  const href = (p: number) => `/admin/users?${new URLSearchParams({ range, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  const csv = `/admin/export/users?${new URLSearchParams(q ? { q } : {})}`;

  return (
    <>
      <AdminPageHeader
        title="Users"
        path="/admin/users"
        range={range}
        description={`Sign-ups in ${rangeText(range)}. Total and active users ignore the range.`}
        actions={
          <a href={csv} className={buttonClass("secondary")} download>
            <Download size={16} aria-hidden />
            Download CSV
          </a>
        }
      />
      <Stats>
        <Stat label="Total users" value={int(u.total)} hint="All time" />
        <Stat label="New users" value={int(u.newInRange)} hint={rangeHint(range)} />
        <Stat label="Active, last 7 days" value={int(u.active7d)} hint="Published or connected an account" />
        <Stat label="Active, last 30 days" value={int(u.active30d)} hint="Published or connected an account" />
      </Stats>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <Panel title="New users per day">
          <LineChart data={u.newPerDay} label="New users per day" unit="users" />
        </Panel>
        <Panel title="How they signed up">
          <MeterList
            label="Sign-ups by method"
            rows={[
              { name: "Google", value: u.byMethod.google, of: methodTotal, figure: int(u.byMethod.google) },
              { name: "Email", value: u.byMethod.emailPassword, of: methodTotal, figure: int(u.byMethod.emailPassword) },
              ...(u.byMethod.other ? [{ name: "Other", value: u.byMethod.other, of: methodTotal, figure: int(u.byMethod.other) }] : []),
            ].filter(() => methodTotal > 0)}
          />
          <h3 className="mt-2 text-base">Email verified</h3>
          <MeterList
            label="Verified and unverified emails"
            rows={[
              { name: "Verified", value: u.verified, of: verifyTotal, figure: int(u.verified) },
              { name: "Not yet", value: u.unverified, of: verifyTotal, figure: int(u.unverified) },
            ].filter(() => verifyTotal > 0)}
          />
        </Panel>
      </div>

      <section aria-labelledby="all-users" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 id="all-users" className="text-[22px]">
              All users
            </h2>
            <p className="text-[13px] text-muted">
              {q ? `${int(list.total)} matching “${q}”. ` : `${int(list.total)} in total, newest first. `}Emails are masked; revealing one
              is logged.
            </p>
          </div>
          <form role="search" action="/admin/users" className="flex w-full gap-2 sm:w-auto">
            <input type="hidden" name="range" value={range} />
            <label htmlFor="user-search" className="sr-only">
              Search by email
            </label>
            <Input
              id="user-search"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Search by email"
              className="sm:w-64"
              maxLength={100}
            />
            <button type="submit" className={buttonClass("secondary", "shrink-0")}>
              <Search size={16} aria-hidden />
              Search
            </button>
          </form>
        </div>

        {list.rows.length ? (
          <Table
            caption="Users, newest first"
            minWidth={720}
            columns={[
              { label: "Email" },
              { label: "Signed up" },
              { label: "Method" },
              { label: "Verified" },
              { label: "Plan" },
              { label: "Updates" },
              { label: "Posts", align: "right" },
            ]}
          >
            {list.rows.map((r) => (
              <tr key={r.id} className={tr}>
                <td className={td}>
                  <RevealEmail userId={r.id} masked={r.maskedEmail} />
                </td>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{day(r.signedUpAt)}</td>
                <td className={td}>{r.method === "google" ? "Google" : r.method === "email" ? "Email" : "Other"}</td>
                <td className={td}>{r.verified ? "Yes" : "No"}</td>
                <td className={td}>{titleCase(r.plan)}</td>
                <td className={td}>{r.productUpdates ? "On" : "Off"}</td>
                <td className={cx(td, "text-right tabular-nums")}>{int(r.posts)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="border border-divider p-4 text-sm text-muted">{q ? "No users match that search." : "No users yet."}</p>
        )}

        {list.pageCount > 1 ? (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
            {list.page > 1 ? (
              <Link href={href(list.page - 1)} className={buttonClass("secondary")}>
                <ChevronLeft size={16} aria-hidden />
                Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted">
              Page {list.page} of {list.pageCount}
            </span>
            {list.page < list.pageCount ? (
              <Link href={href(list.page + 1)} className={buttonClass("secondary")}>
                Older
                <ChevronRight size={16} aria-hidden />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </>
  );
}

export default function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[96px]" />
          <Skeleton className="h-[320px]" />
          <Skeleton className="h-[360px]" />
        </>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
