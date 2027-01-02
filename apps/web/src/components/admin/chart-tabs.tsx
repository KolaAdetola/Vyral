"use client";

/**
 * The Overview's one chart, with tabs: New users, Posts, Waitlist joins. One chart shows at a time;
 * each keeps the chart's own "Show as table". Arrow keys move between tabs (the ARIA tabs pattern).
 */
import { useId, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { LineChart } from "./line-chart";

export interface ChartTab {
  key: string;
  label: string;
  unit: string;
  data: { day: string; count: number }[];
  /** A short total under the tabs, e.g. "12 in the last 30 days". */
  total: string;
}

export function ChartTabs({ tabs }: { tabs: ChartTab[] }) {
  const [i, setI] = useState(0);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tab = tabs[i];
  const move = (next: number) => {
    const n = (next + tabs.length) % tabs.length;
    setI(n);
    refs.current[n]?.focus();
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div role="tablist" aria-label="Chart" className="flex border-b border-divider">
        {tabs.map((t, n) => (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[n] = el;
            }}
            id={`${id}-tab-${n}`}
            role="tab"
            type="button"
            aria-selected={n === i}
            aria-controls={`${id}-panel`}
            tabIndex={n === i ? 0 : -1}
            onClick={() => setI(n)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") move(n + 1);
              else if (e.key === "ArrowLeft") move(n - 1);
              else if (e.key === "Home") move(0);
              else if (e.key === "End") move(tabs.length - 1);
              else return;
              e.preventDefault();
            }}
            className={cx(
              "-mb-px min-h-11 cursor-pointer border-b-2 px-3 text-sm whitespace-nowrap",
              n === i ? "border-accent font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${i}`} className="flex min-w-0 flex-col gap-2">
        <p className="text-[13px] text-muted">{tab.total}</p>
        <LineChart key={tab.key} data={tab.data} label={tab.label} unit={tab.unit} />
      </div>
    </div>
  );
}
