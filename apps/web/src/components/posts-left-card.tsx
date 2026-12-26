/**
 * The sidebar's last item: posts left this month, a bar of used over the plan's limit, and when the
 * count resets. Numbers come from getWorkspaceUsage and the limits in packages/shared/src/plans.ts.
 */
import Link from "next/link";
import { postsLeftView, type WorkspaceUsageView } from "@/lib/billing";
import { cx } from "@/components/ui";

function barTone(u: WorkspaceUsageView) {
  if (u.limit === null) return "bg-accent";
  if (u.fraction >= 1) return u.billingEnabled ? "bg-err" : "bg-warn";
  return u.fraction >= 0.8 ? "bg-warn" : "bg-accent";
}

export function PostsLeftCard({ usage, className }: { usage: WorkspaceUsageView; className?: string }) {
  const v = postsLeftView(usage);
  return (
    <section aria-label="Posts this month" className={cx("flex flex-col gap-2 border border-divider p-3", className)}>
      <p className="leading-tight">
        <span className="font-heading text-[19px] font-semibold tabular-nums">{v.headline}</span>
        {v.suffix ? <span className="text-sm text-muted"> {v.suffix}</span> : null}
      </p>
      {v.meter ? (
        <span
          role="meter"
          aria-label="Posts used this month"
          aria-valuemin={0}
          aria-valuemax={v.meter.limit}
          aria-valuenow={v.meter.used}
          aria-valuetext={`${v.meter.used} of ${v.meter.limit} used`}
          className="block h-1.5 w-full bg-divider"
        >
          <span className={cx("block h-full", barTone(usage))} style={{ width: `${usage.fraction * 100}%` }} />
        </span>
      ) : null}
      <p className="text-xs leading-snug text-pretty text-muted">{v.line}</p>
      {v.getMore ? (
        <Link href="/app/billing" className="-my-1 inline-flex min-h-9 items-center self-start text-sm font-semibold">
          Get more posts
        </Link>
      ) : null}
    </section>
  );
}
