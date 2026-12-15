/**
 * "3 of 10 posts this month": the plan's usage in the sidebar (and a short version in the phone
 * header). Links to /app/billing. Tokens only, no hardcoded colours.
 */
import Link from "next/link";
import type { WorkspaceUsageView } from "@/lib/billing";
import { cx } from "@/components/ui";

function barTone(u: WorkspaceUsageView) {
  if (u.limit === null) return "bg-accent";
  if (u.fraction >= 1) return u.billingEnabled ? "bg-err" : "bg-warn";
  return u.fraction >= 0.8 ? "bg-warn" : "bg-accent";
}

export function UsageMeter({ usage }: { usage: WorkspaceUsageView }) {
  return (
    <Link
      href="/app/billing"
      className="flex flex-col gap-1.5 border border-divider p-2.5 text-foreground no-underline hover:bg-foreground/4"
    >
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold">{usage.plan.name} plan</span>
        {usage.creditBalance > 0 ? <span className="text-muted">{usage.creditBalance} credits</span> : null}
      </span>
      {usage.limit !== null ? (
        <span
          role="meter"
          aria-label="Posts used this month"
          aria-valuemin={0}
          aria-valuemax={usage.limit}
          aria-valuenow={Math.min(usage.used, usage.limit)}
          className="block h-1 w-full bg-divider"
        >
          <span className={cx("block h-full", barTone(usage))} style={{ width: `${usage.fraction * 100}%` }} />
        </span>
      ) : null}
      <span className="text-xs text-muted">{usage.label}</span>
    </Link>
  );
}

/** Phone header: just the count, e.g. "3/10". */
export function UsageChip({ usage }: { usage: WorkspaceUsageView }) {
  const text = usage.limit === null ? `${usage.used}` : `${usage.used}/${usage.limit}`;
  return (
    <Link
      href="/app/billing"
      aria-label={`${usage.label}. Plan and usage`}
      className="inline-flex min-h-11 items-center px-2 text-sm text-muted no-underline hover:text-foreground"
    >
      {text} posts
    </Link>
  );
}
