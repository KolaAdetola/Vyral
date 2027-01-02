/**
 * /admin/emails/[id]: one campaign's counts, why it's paused or stopped, and the sends that failed
 * (masked address and error code only). Never the email body of a reply, never a plain address.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AdminPageHeader, int, Panel, Stat, Stats, Table, td, tr, when } from "@/components/admin/kit";
import { cx, Skeleton } from "@/components/ui";
import { adminCampaign } from "@/lib/admin-data";
import { AUDIENCE_LABEL, TEMPLATE_LABEL } from "../labels";
import { StatusBadge } from "../status-badge";
import { ResumeButton } from "./resume-button";

const lagosTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

const ERROR_TEXT: Record<string, string> = {
  INTERRUPTED: "The worker stopped mid-send. Not resent, so nobody gets it twice.",
  EMAIL_NOT_CONFIGURED: "Email isn't set up on the worker.",
  SEND_FAILED: "The email service refused it.",
};

function errorText(code: string | null): string {
  if (!code) return "Unknown";
  if (ERROR_TEXT[code]) return ERROR_TEXT[code];
  if (code.startsWith("HTTP_")) return `The email service answered ${code.slice(5)}.`;
  return code;
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const c = await adminCampaign(id);
  if (!c) notFound();

  const note =
    c.status === "PAUSED_CAP"
      ? `Paused: daily cap reached. ${int(c.pending)} left. Continues ${c.resumeAt ? `${lagosTime(c.resumeAt)} (Lagos time)` : "tomorrow"}.`
      : c.status === "FAILED"
        ? `Stopped: email isn't set up on the worker. ${int(c.pending)} left to send.`
        : c.status === "QUEUED"
          ? "Waiting for the worker to pick it up."
          : c.status === "SENDING"
            ? `Sending now. ${int(c.pending)} left.`
            : c.sentAt
              ? `Finished ${when(c.sentAt)}.`
              : "Finished.";

  return (
    <>
      <Link
        href="/admin/emails?tab=sent"
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted no-underline hover:text-foreground"
      >
        <ArrowLeft size={16} aria-hidden />
        All sent emails
      </Link>
      <AdminPageHeader
        title={c.subject}
        path={`/admin/emails/${c.id}`}
        description={
          <>
            {TEMPLATE_LABEL[c.template as keyof typeof TEMPLATE_LABEL] ?? c.template} to{" "}
            {(AUDIENCE_LABEL[c.audience as keyof typeof AUDIENCE_LABEL] ?? c.audience).toLowerCase()}. Created {when(c.createdAt)} by{" "}
            <span className="font-mono">{c.createdBy}</span>.
          </>
        }
      />

      <Stats>
        <Stat label="Recipients" value={int(c.recipients)} />
        <Stat label="Sent" value={int(c.sent)} />
        <Stat label="Failed" value={int(c.failed)} />
        <Stat label="Skipped" value={int(c.skipped)} hint="Unsubscribed before their turn" />
        <Stat label="Left to send" value={int(c.pending)} />
      </Stats>

      <Panel title="Status" action={<StatusBadge status={c.status} />}>
        <p className={cx("text-sm", c.status === "PAUSED_CAP" ? "text-warn" : c.status === "FAILED" ? "text-err" : "text-muted")}>{note}</p>
        {(c.status === "PAUSED_CAP" || c.status === "FAILED") && c.pending > 0 ? <ResumeButton id={c.id} /> : null}
      </Panel>

      <section aria-labelledby="problems" className="flex flex-col gap-3">
        <h2 id="problems" className="text-[22px]">
          Failed sends
        </h2>
        {c.problems.length ? (
          <Table
            caption="Failed sends: masked address and error"
            minWidth={520}
            columns={[{ label: "Recipient" }, { label: "Status" }, { label: "Error" }]}
          >
            {c.problems.map((p, n) => (
              <tr key={n} className={tr}>
                <td className={cx(td, "font-mono text-[13px]")}>{p.maskedEmail}</td>
                <td className={td}>{p.status === "FAILED" ? "Failed" : p.status === "BOUNCED" ? "Bounced" : "Marked as spam"}</td>
                <td className={td}>
                  <span className="font-mono text-[13px]">{p.errorCode ?? "UNKNOWN"}</span>
                  <span className="block text-xs text-muted">{errorText(p.errorCode)}</span>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="border border-divider p-4 text-sm text-muted">None. Every send so far went through or was skipped.</p>
        )}
      </section>
    </>
  );
}

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[86px]" />
          <Skeleton className="h-[120px]" />
        </>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}
