import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { CircleCheck, CircleX, Download, LoaderCircle, type LucideIcon } from "lucide-react";
import { ADMIN_RANGES, type AdminRange, type AdminStats } from "@vywal/db";
import { LineChart } from "@/components/admin/line-chart";
import { Alert, buttonClass, cx, PLATFORM, type PlatformKey, Skeleton } from "@/components/ui";
import { adminStats, parseRange, RANGE_LABEL } from "@/lib/admin-data";
import { AdminHeader } from "./admin-header";
import { RevealEmail } from "./reveal-email";

export const metadata: Metadata = { title: "Admin · Vywal", robots: { index: false, follow: false } };

// ── Formatting ─────────────────────────────────────────────────────────────

const int = (n: number) => n.toLocaleString("en-GB");
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

function ago(iso: string | null, now: string): string {
  if (!iso) return "Never";
  const mins = Math.round((Date.parse(now) - Date.parse(iso)) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

function bytes(n: number | null): string {
  if (n === null) return "None yet";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

function duration(s: number | null): string {
  if (s === null) return "None yet";
  if (s < 90) return `${s} s`;
  if (s < 90 * 60) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

const platformName = (p: string) => PLATFORM[p as PlatformKey]?.name ?? p;

// ── Pieces ─────────────────────────────────────────────────────────────────

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-divider pt-6" aria-labelledby={`s-${title}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`s-${title}`} className="text-[26px] md:text-[28px]">
          {title}
        </h2>
        {note ? <p className="text-[13px] text-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A stat tile: the label in sentence case, the number, and an optional line under it. */
function Stat({ label, value, hint, icon: Icon, iconClass }: { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; iconClass?: string }) {
  return (
    <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-1 bg-surface p-3">
      <dt className="flex items-center gap-1.5 text-[13px] text-muted">
        {Icon ? <Icon size={15} aria-hidden className={cx("shrink-0", iconClass)} /> : null}
        {label}
      </dt>
      <dd className="text-[26px] leading-none font-semibold text-foreground">{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

/** A row of stat tiles that wraps; the last row stretches, so there's never an empty cell. */
function Stats({ children }: { children: ReactNode }) {
  return <dl className="flex flex-wrap gap-px border border-divider bg-divider">{children}</dl>;
}

/** One row per item: its name, a bar against the whole, and the figure. The bar never carries the number alone. */
function MeterList({ rows, label }: { rows: { name: string; value: number; of: number; figure: string }[]; label: string }) {
  if (!rows.length) return <p className="text-sm text-muted">Nothing in this range yet.</p>;
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(84px,auto)_1fr_auto] items-center gap-3 text-sm">
          <span>{r.name}</span>
          <span
            role="meter"
            aria-label={r.name}
            aria-valuemin={0}
            aria-valuemax={r.of}
            aria-valuenow={r.value}
            aria-valuetext={r.figure}
            className="block h-2 bg-accent-100"
          >
            <span className="block h-full bg-accent" style={{ width: `${r.of ? Math.min(100, (r.value / r.of) * 100) : 0}%` }} />
          </span>
          <span className="text-right tabular-nums">{r.figure}</span>
        </li>
      ))}
    </ul>
  );
}

function Panel({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-3 border border-divider p-4", className)}>
      <h3 className="text-[19px]">{title}</h3>
      {children}
    </div>
  );
}

// ── Sections ───────────────────────────────────────────────────────────────

function Users({ s, rangeText, rangeHint }: { s: AdminStats; rangeText: string; rangeHint: string }) {
  const u = s.users;
  const methodTotal = u.byMethod.google + u.byMethod.emailPassword + u.byMethod.other;
  return (
    <Section title="Users" note={`Sign-ups in ${rangeText}. Total and active users ignore the range.`}>
      <Stats>
        <Stat label="Total users" value={int(u.total)} hint="All time" />
        <Stat label="New users" value={int(u.newInRange)} hint={rangeHint} />
        <Stat label="Active, last 7 days" value={int(u.active7d)} hint="Published or connected an account" />
        <Stat label="Active, last 30 days" value={int(u.active30d)} hint="Published or connected an account" />
      </Stats>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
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
          <h4 className="mt-2 text-base">Email verified</h4>
          <MeterList
            label="Verified and unverified emails"
            rows={[
              { name: "Verified", value: u.verified, of: u.verified + u.unverified, figure: int(u.verified) },
              { name: "Not yet", value: u.unverified, of: u.verified + u.unverified, figure: int(u.unverified) },
            ].filter(() => u.verified + u.unverified > 0)}
          />
        </Panel>
      </div>
    </Section>
  );
}

function Waitlist({ s, rangeText }: { s: AdminStats; rangeText: string }) {
  const w = s.waitlist;
  return (
    <Section
      title="Waitlist"
      note={
        <>
          In {rangeText}. <Link href="/admin/waitlist">Open the waitlist</Link>
        </>
      }
    >
      <Stats>
        <Stat label="Joined" value={int(w.joined)} hint={`${int(w.onListNow)} on the list now`} />
        <Stat label="Invited" value={int(w.invited)} />
        <Stat label="Signed up after invite" value={int(w.signedUp)} />
        <Stat label="Conversion" value={w.conversionPct === null ? "None yet" : `${w.conversionPct}%`} hint="Signed up ÷ invited" />
        <Stat label="Unsubscribed" value={int(w.unsubscribed)} />
      </Stats>
      <Panel title="Waitlist joins per day">
        <LineChart data={w.joinsPerDay} label="Waitlist joins per day" unit="joins" />
      </Panel>
    </Section>
  );
}

function Posts({ s, rangeText }: { s: AdminStats; rangeText: string }) {
  const p = s.posts;
  return (
    <Section title="Posts" note={`Created in ${rangeText}. A post has one target per platform.`}>
      <Stats>
        <Stat label="Posts" value={int(p.posts)} />
        <Stat label="Post targets" value={int(p.targets)} />
        <Stat label="Published" value={int(p.published)} icon={CircleCheck} iconClass="text-ok" />
        <Stat label="Failed" value={int(p.failed)} icon={CircleX} iconClass="text-err" />
        <Stat label="In progress" value={int(p.inProgress)} icon={LoaderCircle} iconClass="text-muted" hint="Queued or posting" />
      </Stats>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Panel title="Posts per day">
          <LineChart data={p.postsPerDay} label="Posts per day" unit="posts" />
        </Panel>
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Success rate by platform">
            <MeterList
              label="Published share of finished targets, by platform"
              rows={p.perPlatform
                .filter((r) => r.published + r.failed > 0)
                .map((r) => ({
                  name: platformName(r.platform),
                  value: r.published,
                  of: r.published + r.failed,
                  figure: `${r.successPct}%`,
                }))}
            />
            <p className="text-xs text-muted">Published ÷ (published + failed). Time from Publish to published: {duration(p.avgSecondsToPublish)} on average.</p>
          </Panel>
          <Panel title="Top errors">
            {p.topErrors.length ? (
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">Most common error codes on failed targets</caption>
                <thead className="text-[13px] text-muted">
                  <tr>
                    <th scope="col" className="pb-1.5 font-medium">
                      Code
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-medium">
                      Failed
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {p.topErrors.map((e) => (
                    <tr key={e.code} className="border-t border-hairline">
                      <td className="py-1.5 font-mono text-[13px] break-all">{e.code}</td>
                      <td className="py-1.5 text-right tabular-nums">{int(e.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-muted">No failed targets in this range.</p>
            )}
          </Panel>
        </div>
      </div>
    </Section>
  );
}

function AccountsAndUsage({ s, rangeText }: { s: AdminStats; rangeText: string }) {
  const a = s.accounts;
  const u = s.usage;
  const b = u.postsThisMonth;
  const half = Math.floor(b.limit / 2);
  const freeTotal = b.zero + b.low + b.high + b.atLimit;
  return (
    <div className="grid gap-x-8 lg:grid-cols-2">
      <Section title="Accounts" note="Right now, whatever the range">
        <Stats>
          {a.connected.length ? (
            a.connected.map((c) => <Stat key={c.platform} label={`${platformName(c.platform)} connected`} value={int(c.count)} />)
          ) : (
            <Stat label="Connected accounts" value="0" />
          )}
          <Stat label="Disconnected or expired" value={int(a.disconnectedOrExpired)} hint="Need reconnecting" />
        </Stats>
      </Section>
      <Section title="Usage and cost" note={`Videos uploaded in ${rangeText}. Storage is all time.`}>
        <Stats>
          <Stat label="Videos uploaded" value={int(u.videos)} />
          <Stat label="Storage used" value={bytes(u.storageBytes)} hint={`Average file ${bytes(u.avgFileBytes)}`} />
          <Stat label="Workspaces" value={int(u.workspaces)} />
        </Stats>
        <Panel title="Free plan posts this month">
          <MeterList
            label={`Free workspaces by posts used this month, out of ${b.limit}`}
            rows={[
              { name: "0 posts", value: b.zero, of: freeTotal, figure: int(b.zero) },
              { name: `1–${half} posts`, value: b.low, of: freeTotal, figure: int(b.low) },
              { name: `${half + 1}–${b.limit - 1} posts`, value: b.high, of: freeTotal, figure: int(b.high) },
              { name: `${b.limit} of ${b.limit}`, value: b.atLimit, of: freeTotal, figure: int(b.atLimit) },
            ].filter(() => freeTotal > 0)}
          />
          <p className="text-xs text-muted">Workspaces on the Free plan, by posts used since the 1st (Lagos time).</p>
        </Panel>
      </Section>
    </div>
  );
}

function Health({ s }: { s: AdminStats }) {
  const h = s.health;
  return (
    <Section title="Health" note="The publishing queue, right now">
      {!h.available ? (
        <Alert tone="warning" title="Queue not found.">
          The worker has never started against this database, so there are no queue tables to read.
        </Alert>
      ) : h.stalled ? (
        <Alert tone="danger" title="The worker looks stuck.">
          Jobs have been waiting over 15 minutes and none has finished in that time. Check the worker on Render and its /health
          ping.
        </Alert>
      ) : null}
      <Stats>
        <Stat label="Queued" value={int(h.queued)} />
        <Stat label="Active" value={int(h.active)} />
        <Stat label="Failed" value={int(h.failed)} icon={h.failed ? CircleX : undefined} iconClass="text-err" />
        <Stat label="Worker heartbeat" value={ago(h.lastHeartbeat, s.generatedAt)} hint={h.lastHeartbeat ? when(h.lastHeartbeat) : undefined} />
        <Stat label="Last job finished" value={ago(h.lastCompleted, s.generatedAt)} hint={h.lastCompleted ? when(h.lastCompleted) : undefined} />
      </Stats>
    </Section>
  );
}

function RecentUsers({ s }: { s: AdminStats }) {
  return (
    <Section title="Recent users" note="The 20 newest. Emails are masked; revealing one is logged.">
      <div className="overflow-x-auto border border-divider">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <caption className="sr-only">The 20 most recent users, newest first</caption>
          <thead className="border-b border-divider text-[13px] text-muted">
            <tr>
              {["Email", "Signed up", "Method", "Verified", "Plan", "Posts"].map((h) => (
                <th key={h} scope="col" className={cx("px-3 py-2.5 font-medium", h === "Posts" && "text-right")}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.recentUsers.map((u) => (
              <tr key={u.id} className="border-b border-hairline last:border-b-0">
                <td className="px-3 py-2">
                  <RevealEmail userId={u.id} masked={u.maskedEmail} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{day(u.signedUpAt)}</td>
                <td className="px-3 py-2">{u.method === "google" ? "Google" : u.method === "email" ? "Email" : "Other"}</td>
                <td className="px-3 py-2">{u.verified ? "Yes" : "No"}</td>
                <td className="px-3 py-2">{u.plan[0] + u.plan.slice(1).toLowerCase()}</td>
                <td className="px-3 py-2 text-right tabular-nums">{int(u.posts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────

function RangeFilter({ range }: { range: AdminRange }) {
  return (
    <nav aria-label="Date range" className="flex flex-wrap border border-divider">
      {ADMIN_RANGES.map((r) => (
        <Link
          key={r}
          href={`/admin?range=${r}`}
          aria-current={r === range ? "true" : undefined}
          className={cx(
            "inline-flex min-h-11 flex-1 items-center justify-center px-3 text-sm no-underline sm:flex-none",
            r === range ? "bg-accent-100 font-semibold text-accent-900" : "text-muted hover:bg-foreground/4 hover:text-foreground",
          )}
        >
          {RANGE_LABEL[r]}
        </Link>
      ))}
    </nav>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const range = parseRange((await searchParams).range);
  const s = await adminStats(range);
  const rangeText = range === "all" ? "all time" : `the last ${RANGE_LABEL[range]}`;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[34px] md:text-[40px]">Overview</h1>
          <p className="text-muted">Totals across every workspace. Numbers from {when(s.generatedAt)}, refreshed every minute.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/admin/export/daily?range=${range}`} className={buttonClass("secondary")} download>
            <Download size={16} aria-hidden />
            Daily numbers CSV
          </a>
          <a href="/admin/waitlist/export" className={buttonClass("secondary")} download>
            <Download size={16} aria-hidden />
            Waitlist CSV
          </a>
        </div>
      </div>
      <RangeFilter range={range} />
      <Users s={s} rangeText={rangeText} rangeHint={range === "all" ? "All time" : `Last ${RANGE_LABEL[range]}`} />
      <Waitlist s={s} rangeText={rangeText} />
      <Posts s={s} rangeText={rangeText} />
      <AccountsAndUsage s={s} rangeText={rangeText} />
      <Health s={s} />
      <RecentUsers s={s} />
    </>
  );
}

export default function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AdminHeader current="/admin" />
      <main id="main" className="mx-auto flex w-full max-w-[1184px] flex-col gap-6 px-4 py-8 md:px-8">
        <Suspense fallback={<Skeleton className="h-[640px]" />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
