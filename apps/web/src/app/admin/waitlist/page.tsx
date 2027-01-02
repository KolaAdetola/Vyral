import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { HomeLink } from "@/components/brand";
import { Badge, buttonClass, EmptyState, Skeleton } from "@/components/ui";
import { requireAdmin } from "@/lib/admin";
import { inviteOnly } from "@/lib/invites";
import { listWaitlist, statusOf, type WaitlistStatus } from "@/lib/waitlist";
import { CreateInviteCode, InviteButton } from "./controls";

export const metadata: Metadata = { title: "Waitlist · Vywal admin", robots: { index: false, follow: false } };

const STATUS: Record<WaitlistStatus, { label: string; tone: "neutral" | "accent" | "outline" }> = {
  waiting: { label: "Waiting", tone: "neutral" },
  invited: { label: "Invited", tone: "accent" },
  unsubscribed: { label: "Unsubscribed", tone: "outline" },
};
const ROLE: Record<string, string> = { CREATOR: "Creator", MANAGER: "Manager", AGENCY: "Agency", OTHER: "Other" };
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

async function Content() {
  await connection();
  await requireAdmin();
  const rows = await listWaitlist(500);
  const counts = { waiting: 0, invited: 0, unsubscribed: 0 } as Record<WaitlistStatus, number>;
  for (const r of rows) counts[statusOf(r)] += 1;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[34px] md:text-[40px]">Waitlist</h1>
          <p className="text-muted">
            {rows.length} {rows.length === 1 ? "person" : "people"}: {counts.waiting} waiting, {counts.invited} invited,{" "}
            {counts.unsubscribed} unsubscribed. Invite-only sign-up is {inviteOnly() ? "on" : "off"}.
          </p>
        </div>
        <a href="/admin/waitlist/export" className={buttonClass("secondary")} download>
          <Download size={16} aria-hidden />
          Download CSV
        </a>
      </div>

      <CreateInviteCode />

      {rows.length === 0 ? (
        <EmptyState title="No one on the waitlist yet">People who join from the landing page show up here.</EmptyState>
      ) : (
        <div className="overflow-x-auto border border-divider">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <caption className="sr-only">Waitlist entries, newest first</caption>
            <thead className="border-b border-divider text-[13px] text-muted">
              <tr>
                <th scope="col" className="px-3 py-2.5 font-medium">Email</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Role</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Platforms</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Joined</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const status = statusOf(r);
                return (
                  <tr key={r.id} className="border-b border-hairline align-top last:border-b-0">
                    <td className="px-3 py-3 break-all">{r.email}</td>
                    <td className="px-3 py-3 text-muted">{r.role ? ROLE[r.role] : "Not said"}</td>
                    <td className="px-3 py-3 text-muted">{r.platforms.length ? r.platforms.join(", ") : "Not said"}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">{day(r.createdAt)}</td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
                    </td>
                    <td className="px-3 py-3">
                      {status === "unsubscribed" ? null : <InviteButton id={r.id} label={status === "invited" ? "Resend invite" : "Invite"} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function AdminWaitlistPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-divider">
        <div className="mx-auto flex h-[60px] max-w-[1184px] items-center gap-3 px-4 md:px-8">
          <HomeLink />
          <span className="text-sm text-muted">Admin</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[1184px] flex-col gap-6 px-4 py-8 md:px-8">
        <Suspense fallback={<Skeleton className="h-[420px]" />}>
          <Content />
        </Suspense>
      </main>
    </div>
  );
}
