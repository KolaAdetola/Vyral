/**
 * /admin/health: the job queue right now. Queued, active and failed counts, the worker's last
 * heartbeat and finished job, and the latest failed jobs with their error code only (never a
 * message or the job's data). Refresh reads it live instead of from the 60-second cache.
 */
import { connection } from "next/server";
import { Suspense } from "react";
import { CircleX } from "lucide-react";
import { AdminPageHeader, ago, int, Stat, Stats, Table, td, tr, when } from "@/components/admin/kit";
import { Alert, cx, Skeleton } from "@/components/ui";
import { heartbeatStale } from "@/lib/admin-attention";
import { adminStats } from "@/lib/admin-data";
import { RefreshButton } from "./refresh-button";

async function Content() {
  await connection();
  // The queue doesn't depend on the range; any range's stats carry the same health block.
  const s = await adminStats("7d");
  const h = s.health;
  return (
    <>
      <AdminPageHeader
        title="Health"
        path="/admin/health"
        description={`The job queue and worker, as of ${when(s.generatedAt)}.`}
        actions={<RefreshButton />}
      />
      {!h.available ? (
        <Alert tone="warning" title="Queue not found.">
          The worker has never started against this database, so there are no queue tables to read.
        </Alert>
      ) : h.stalled ? (
        <Alert tone="danger" title="The worker looks stuck.">
          Jobs have been waiting over 15 minutes and none has finished in that time. Check the worker on Render and its /health ping.
        </Alert>
      ) : heartbeatStale(s) ? (
        <Alert tone="danger" title="No heartbeat for over 15 minutes.">
          The worker hasn&apos;t checked in. It may be asleep or crashed: check it on Render and the cron ping to /health.
        </Alert>
      ) : null}
      <Stats>
        <Stat label="Queued" value={int(h.queued)} hint={h.scheduled ? `+${int(h.scheduled)} scheduled for later` : "Due now"} />
        <Stat label="Active" value={int(h.active)} />
        <Stat label="Failed" value={int(h.failed)} icon={h.failed ? CircleX : undefined} iconClass="text-err" />
        <Stat
          label="Worker heartbeat"
          value={ago(h.lastHeartbeat, s.generatedAt)}
          hint={h.lastHeartbeat ? when(h.lastHeartbeat) : undefined}
        />
        <Stat
          label="Last job finished"
          value={ago(h.lastCompleted, s.generatedAt)}
          hint={h.lastCompleted ? when(h.lastCompleted) : undefined}
        />
      </Stats>
      <section aria-labelledby="failed-jobs" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="failed-jobs" className="text-[22px]">
            Failed jobs
          </h2>
          <p className="text-[13px] text-muted">The 10 most recent jobs that ran out of retries. Error codes only.</p>
        </div>
        {h.failedJobs.length ? (
          <Table caption="Recent failed jobs" minWidth={420} columns={[{ label: "Queue" }, { label: "Failed" }, { label: "Error code" }]}>
            {h.failedJobs.map((j, n) => (
              <tr key={n} className={tr}>
                <td className={cx(td, "font-mono text-[13px]")}>{j.queue}</td>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{j.at ? when(j.at) : "Unknown"}</td>
                <td className={cx(td, "font-mono text-[13px]")}>{j.code}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="border border-divider p-4 text-sm text-muted">
            {h.available ? "No failed jobs." : "Nothing to show until the worker has run."}
          </p>
        )}
      </section>
    </>
  );
}

export default function AdminHealthPage() {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton className="h-[72px]" />
          <Skeleton className="h-[96px]" />
          <Skeleton className="h-[200px]" />
        </>
      }
    >
      <Content />
    </Suspense>
  );
}
