import type { Metadata } from "next";
import { Suspense } from "react";
import { Check } from "lucide-react";
import { CREDIT_PACK, PLANS, PLAN_KEYS, priceUsd } from "@vywal/shared";
import { getCurrentContext } from "@/lib/context";
import { fmtNaira, fmtResetDay, getWorkspaceUsage, planFeatures } from "@/lib/billing";
import { UsageMeter } from "@/components/usage-meter";
import { Alert, Badge, Button, Card, Corners, PageHeader, Skeleton, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Plan and usage · Vywal" };

const TITLE = "Plan and usage";
const DESCRIPTION = "What your workspace can post each month.";

/** The design's pricing card price (design/source/landing.dc.html): naira first, dollars under it when set. */
function Price({ ngn, usd, per }: { ngn: number; usd: number | null; per?: string }) {
  return (
    <div>
      <span className="font-heading text-[40px] leading-none font-semibold tabular-nums">{fmtNaira(ngn)}</span>
      {per ? <span className="text-muted"> {per}</span> : null}
      <div className="min-h-5 text-[13px] text-muted">{usd ? `or $${usd}` : ngn === 0 ? "No card needed" : " "}</div>
    </div>
  );
}

function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-1 flex-col gap-2">
      {items.map((f) => (
        <li key={f} className="flex gap-2 text-[15px]">
          <Check size={18} aria-hidden className="shrink-0 text-accent-700" />
          {f}
        </li>
      ))}
    </ul>
  );
}

function ComingSoon() {
  // Paystack isn't connected yet, so every buy button waits, whether billing is on or off.
  return (
    <Button type="button" variant="secondary" disabled className="w-full">
      Coming soon
    </Button>
  );
}

async function BillingContent() {
  const ctx = await getCurrentContext();
  const usage = await getWorkspaceUsage(ctx);

  return (
    <>
      {!usage.billingEnabled ? (
        <Alert tone="info" title="Vywal is free during the beta.">
          Your usage shows here, but nothing is limited yet. Paid plans and credits come after the beta.
        </Alert>
      ) : null}

      <Card title="This month">
        <div className="max-w-[360px]">
          <UsageMeter usage={usage} />
        </div>
        <p className="text-sm text-muted">
          A post is one video, however many accounts it goes to. The count starts again on {fmtResetDay(usage.resetsAt)}.
          {usage.creditBalance > 0
            ? ` You have ${usage.creditBalance} credits; they're used only after this month's posts run out.`
            : ""}
        </p>
      </Card>

      <section aria-labelledby="plans-h" className="flex flex-col gap-4">
        <h2 id="plans-h" className="text-[22px]">
          Plans
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-5">
          {PLAN_KEYS.map((key) => {
            const p = PLANS[key];
            const current = usage.plan.key === key;
            return (
              <div key={key} className={cx("blueprint flex flex-col gap-4 p-5", current && "border border-accent bg-accent/5")}>
                <Corners />
                <div className="flex min-h-[26px] items-center justify-between gap-2">
                  <h3 className="text-[26px]">{p.name}</h3>
                  {current ? <Badge tone="accent">Your plan</Badge> : null}
                </div>
                <p className="text-[15px] text-muted">{p.who}</p>
                <Price ngn={p.priceNgn} usd={priceUsd(p)} per={p.priceNgn ? "/ month" : undefined} />
                <FeatureList items={planFeatures(p)} />
                {current ? (
                  <Button type="button" variant="secondary" disabled className="w-full">
                    Current plan
                  </Button>
                ) : (
                  <ComingSoon />
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="credits-h" className="blueprint flex flex-wrap items-center gap-5 p-5">
        <Corners />
        <div className="flex flex-[1_1_280px] flex-col gap-2">
          <h2 id="credits-h" className="text-[22px]">
            {CREDIT_PACK.name}
          </h2>
          <p className="text-[15px] text-muted">
            {CREDIT_PACK.posts} extra posts on any plan, used only after your monthly posts run out. Credits never expire.
          </p>
        </div>
        <div className="flex flex-[0_1_220px] flex-col gap-3">
          <Price ngn={CREDIT_PACK.priceNgn} usd={priceUsd(CREDIT_PACK)} />
          <ComingSoon />
        </div>
      </section>
    </>
  );
}

export default function BillingPage() {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Suspense
        fallback={
          <>
            <Skeleton className="h-32" />
            <Skeleton className="h-96" />
          </>
        }
      >
        <BillingContent />
      </Suspense>
    </>
  );
}
