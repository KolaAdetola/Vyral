/**
 * /admin/emails: write and send emails to waitlist members and opted-in users (Compose), and see
 * every campaign with its counts (Sent). Sending only records and queues a campaign; the worker
 * sends it in batches under the daily cap. Tabs are ?tab=compose|sent, so each is linkable.
 */
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { appBaseUrl } from "@vywal/shared/server";
import { AdminPageHeader, int, one, Table, td, tr, when, type SearchParams } from "@/components/admin/kit";
import { cx, EmptyState, Skeleton } from "@/components/ui";
import { requireAdmin } from "@/lib/admin";
import { adminCampaigns, adminSendAudit, adminSendQuota } from "@/lib/admin-data";
import { countRecipients, defaultCampaignDeps } from "@/lib/email-campaigns";
import { Compose } from "./compose";
import { AUDIENCE_LABEL, quotaText } from "./labels";
import { StatusBadge } from "./status-badge";

const TABS = [
  { key: "compose", label: "Compose" },
  { key: "sent", label: "Sent" },
] as const;

function Tabs({ tab }: { tab: "compose" | "sent" }) {
  return (
    <nav aria-label="Emails" className="flex border-b border-divider">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={`/admin/emails?tab=${t.key}`}
          aria-current={t.key === tab ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-sm no-underline",
            t.key === tab ? "border-accent font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

async function ComposeTab() {
  const admin = await requireAdmin();
  const deps = defaultCampaignDeps();
  const count = async (audience: "WAITLIST_NOT_INVITED" | "WAITLIST_ALL" | "PRODUCT_UPDATES") => {
    const r = await countRecipients(deps, { audience });
    return r.ok ? r.count : 0;
  };
  const [notInvited, all, updates, quota] = await Promise.all([
    count("WAITLIST_NOT_INVITED"),
    count("WAITLIST_ALL"),
    count("PRODUCT_UPDATES"),
    adminSendQuota(),
  ]);
  return (
    <Compose
      counts={{ WAITLIST_NOT_INVITED: notInvited, WAITLIST_ALL: all, PRODUCT_UPDATES: updates }}
      adminEmail={admin}
      baseUrl={appBaseUrl()}
      quota={quota}
    />
  );
}

async function SentTab() {
  const [campaigns, events, quota] = await Promise.all([adminCampaigns(), adminSendAudit(), adminSendQuota()]);
  return (
    <>
      <p className="text-[13px] text-muted">
        {quotaText(quota)}
      </p>
      {campaigns.length ? (
        <Table
          caption="Email campaigns, newest first"
          minWidth={880}
          columns={[
            { label: "Date" },
            { label: "Subject" },
            { label: "Audience" },
            { label: "Recipients", align: "right" },
            { label: "Sent", align: "right" },
            { label: "Failed", align: "right" },
            { label: "Skipped", align: "right" },
            { label: "Status" },
          ]}
        >
          {campaigns.map((c) => (
            <tr key={c.id} className={tr}>
              <td className={cx(td, "whitespace-nowrap tabular-nums")}>{when(c.createdAt)}</td>
              <td className={cx(td, "max-w-[280px]")}>
                <Link href={`/admin/emails/${c.id}`} className="line-clamp-2 text-accent-700 hover:text-accent">
                  {c.subject}
                </Link>
              </td>
              <td className={td}>{AUDIENCE_LABEL[c.audience as keyof typeof AUDIENCE_LABEL] ?? c.audience}</td>
              <td className={cx(td, "text-right tabular-nums")}>{int(c.recipients)}</td>
              <td className={cx(td, "text-right tabular-nums")}>{int(c.sent)}</td>
              <td className={cx(td, "text-right tabular-nums")}>{int(c.failed)}</td>
              <td className={cx(td, "text-right tabular-nums")}>{int(c.skipped)}</td>
              <td className={td}>
                <StatusBadge status={c.status} />
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <EmptyState title="No emails sent yet">Campaigns you send from Compose show up here with their counts.</EmptyState>
      )}

      <section aria-labelledby="send-log" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="send-log" className="text-[22px]">
            Send log
          </h2>
          <p className="text-[13px] text-muted">From the admin audit log: who sent what, when, and to how many. Never to whom.</p>
        </div>
        {events.length ? (
          <Table
            caption="Recent email actions"
            minWidth={560}
            columns={[
              { label: "When" },
              { label: "Admin" },
              { label: "Action" },
              { label: "Audience" },
              { label: "Count", align: "right" },
            ]}
          >
            {events.map((e, n) => (
              <tr key={n} className={tr}>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{when(e.at)}</td>
                <td className={cx(td, "font-mono text-[13px]")}>{e.admin}</td>
                <td className={td}>
                  {e.action === "email.send" ? "Sent a campaign" : e.action === "email.test" ? "Sent a test" : "Resumed a campaign"}
                </td>
                <td className={td}>{e.audience ? (AUDIENCE_LABEL[e.audience as keyof typeof AUDIENCE_LABEL] ?? e.audience) : "—"}</td>
                <td className={cx(td, "text-right tabular-nums")}>{e.count === null ? "—" : int(e.count)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="border border-divider p-4 text-sm text-muted">Nothing yet.</p>
        )}
      </section>
    </>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  await requireAdmin();
  const tab = one((await searchParams).tab) === "sent" ? "sent" : "compose";
  return (
    <>
      <AdminPageHeader
        title="Emails"
        path="/admin/emails"
        description="Email waitlist members and people who opted in to product updates. Nobody else can be emailed from here."
      />
      <Tabs tab={tab} />
      {tab === "compose" ? <ComposeTab /> : <SentTab />}
    </>
  );
}

export default function AdminEmailsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-11" />
          <Skeleton className="h-[560px]" />
        </>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
