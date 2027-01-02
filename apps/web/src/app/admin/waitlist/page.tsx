/**
 * /admin/waitlist: waitlist numbers, joins per day, and the list itself, with Invite per row,
 * Invite selected (a Beta-invite campaign), a one-off invite link, and the waitlist CSV.
 */
import { connection } from "next/server";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { maskEmail } from "@vywal/db";
import { LineChart } from "@/components/admin/line-chart";
import { AdminPageHeader, day, int, one, Panel, Stat, Stats, type SearchParams } from "@/components/admin/kit";
import { buttonClass, EmptyState, Skeleton } from "@/components/ui";
import { adminStats, parseRange, rangeText } from "@/lib/admin-data";
import { inviteOnly } from "@/lib/invites";
import { listWaitlist } from "@/lib/waitlist";
import { CreateInviteCode } from "./controls";
import { WaitlistTable } from "./waitlist-table";

const ROLE: Record<string, string> = { CREATOR: "Creator", MANAGER: "Manager", AGENCY: "Agency", OTHER: "Other" };
const PLATFORM: Record<string, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", other: "Other" };

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const range = parseRange(one((await searchParams).range));
  // adminStats checks ADMIN_EMAILS before anything is read, including the list below.
  const s = await adminStats(range);
  const rows = await listWaitlist(500);
  const w = s.waitlist;

  return (
    <>
      <AdminPageHeader
        title="Waitlist"
        path="/admin/waitlist"
        range={range}
        description={`Numbers for ${rangeText(range)}; the list is everyone on it now. Invite-only sign-up is ${inviteOnly() ? "on" : "off"}.`}
        actions={
          <a href="/admin/waitlist/export" className={buttonClass("secondary")} download>
            <Download size={16} aria-hidden />
            Waitlist CSV
          </a>
        }
      />
      <Stats>
        <Stat label="Joined" value={int(w.joined)} hint={`${int(w.onListNow)} on the list now`} />
        <Stat label="Invited" value={int(w.invited)} />
        <Stat label="Signed up after invite" value={int(w.signedUp)} />
        <Stat label="Conversion" value={w.conversionPct === null ? "None yet" : `${w.conversionPct}%`} hint="Signed up ÷ invited" />
        <Stat label="Unsubscribed" value={int(w.unsubscribed)} />
      </Stats>
      <Panel title="Joins per day">
        <LineChart data={w.joinsPerDay} label="Waitlist joins per day" unit="joins" />
      </Panel>

      <section aria-labelledby="the-list" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 id="the-list" className="text-[22px]">
              The list
            </h2>
            <p className="text-[13px] text-muted">
              {int(rows.length)} {rows.length === 1 ? "person" : "people"}, newest first. Emails are masked here and in campaign records.
            </p>
          </div>
          <CreateInviteCode />
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No one on the waitlist yet">People who join from the landing page show up here.</EmptyState>
        ) : (
          <WaitlistTable
            rows={rows.map((r) => ({
              id: r.id,
              maskedEmail: maskEmail(r.email),
              role: r.role ? ROLE[r.role] : "Not said",
              platforms: r.platforms.length ? r.platforms.map((p) => PLATFORM[p] ?? p).join(", ") : "Not said",
              joined: day(r.createdAt.toISOString()),
              invited: r.invitedAt ? day(r.invitedAt.toISOString()) : null,
              unsubscribed: r.unsubscribedAt ? day(r.unsubscribedAt.toISOString()) : null,
            }))}
          />
        )}
      </section>
    </>
  );
}

export default function AdminWaitlistPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[96px]" />
          <Skeleton className="h-[300px]" />
          <Skeleton className="h-[360px]" />
        </>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
