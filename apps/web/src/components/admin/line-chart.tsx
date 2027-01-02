"use client";

/**
 * A small daily line chart for the admin page: one series, drawn in inline SVG (no chart library,
 * nothing loaded from a CDN). Colours are tokens, so it follows both themes.
 *  - Labelled axes: clean y ticks with the unit named, dates along the bottom.
 *  - Hover or arrow keys move a crosshair; the value and day show in a readout and are announced.
 *  - "Show as table" lists every day, so no number is only reachable by hovering.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface ChartPoint {
  day: string;
  count: number;
}

const H = 180;
const PAD = { top: 14, right: 40, bottom: 26, left: 36 };

const dayLabel = (day: string, withYear = false) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: withYear ? "numeric" : undefined,
    timeZone: "UTC",
  });

/** A round top for the y axis and 3-4 ticks on whole numbers. */
export function yTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  if (max <= 4) return Array.from({ length: max + 1 }, (_, i) => i);
  const rough = max / 3;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top; v += step) out.push(v);
  return out;
}

const compact = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString("en-GB"));

export function LineChart({ data, label, unit }: { data: ChartPoint[]; label: string; unit: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = data.length;
  const total = data.reduce((s, d) => s + d.count, 0);
  const max = Math.max(0, ...data.map((d) => d.count));
  const ticks = yTicks(max);
  const top = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;

  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.count).toFixed(1)}`).join("");
  const area = n ? `${line}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : "";
  // First, middle and last day along the bottom; fewer when the chart is narrow.
  const xTickIdx = n <= 1 ? [0] : width < 360 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];
  const last = n ? data[n - 1] : null;
  const shown = active ?? null;
  const point = shown !== null ? data[shown] : null;
  const yearSpan = n > 0 && data[0].day.slice(0, 4) !== data[n - 1].day.slice(0, 4);

  function fromPointer(e: PointerEvent<SVGSVGElement>) {
    if (!n) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const i = n <= 1 ? 0 : Math.round(((px - PAD.left) / plotW) * (n - 1));
    setActive(Math.min(n - 1, Math.max(0, i)));
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!n) return;
    const cur = active ?? n - 1;
    const next = e.key === "ArrowLeft" ? cur - 1 : e.key === "ArrowRight" ? cur + 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (next === null) {
      if (e.key === "Escape") setActive(null);
      return;
    }
    e.preventDefault();
    setActive(Math.min(n - 1, Math.max(0, next)));
  }

  const summary = `${label}, ${n} days from ${n ? dayLabel(data[0].day, true) : "no data"}${n ? ` to ${dayLabel(data[n - 1].day, true)}` : ""}. ${total.toLocaleString("en-GB")} in total, at most ${max.toLocaleString("en-GB")} in a day.`;

  return (
    <figure className="flex flex-col gap-2">
      <div
        ref={box}
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={`${summary} Use the left and right arrow keys to read each day.`}
        onKeyDown={onKey}
        onFocus={() => setActive((a) => a ?? (n ? n - 1 : null))}
        onBlur={() => setActive(null)}
        className="relative w-full touch-pan-y"
      >
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          aria-hidden
          className="block max-w-full overflow-visible"
          onPointerMove={fromPointer}
          onPointerDown={fromPointer}
          onPointerLeave={() => setActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-hairline" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                {compact(t)}
              </text>
            </g>
          ))}
          <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} className="stroke-divider" strokeWidth={1} />
          {xTickIdx.map((i, k) => (
            <text
              key={i}
              x={x(i)}
              y={H - 8}
              textAnchor={k === 0 && xTickIdx.length > 1 ? "start" : k === xTickIdx.length - 1 && xTickIdx.length > 1 ? "end" : "middle"}
              className="fill-muted text-[11px]"
            >
              {dayLabel(data[i]?.day ?? "", yearSpan)}
            </text>
          ))}
          {n ? (
            <>
              <path d={area} className="fill-accent" fillOpacity={0.1} />
              <path d={line} fill="none" className="stroke-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {last && shown === null ? (
                <>
                  <circle cx={x(n - 1)} cy={y(last.count)} r={4} className="fill-accent stroke-surface" strokeWidth={2} />
                  <text x={x(n - 1) + 8} y={y(last.count)} dy="0.32em" className="fill-foreground text-[12px] font-semibold tabular-nums">
                    {compact(last.count)}
                  </text>
                </>
              ) : null}
              {point && shown !== null ? (
                <>
                  <line x1={x(shown)} x2={x(shown)} y1={PAD.top} y2={y(0)} className="stroke-muted" strokeWidth={1} />
                  <circle cx={x(shown)} cy={y(point.count)} r={4} className="fill-accent stroke-surface" strokeWidth={2} />
                </>
              ) : null}
            </>
          ) : null}
        </svg>
        {point && shown !== null ? (
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 z-10 flex flex-col border border-divider bg-surface px-2 py-1 text-xs shadow-md"
            style={{
              left: Math.min(Math.max(x(shown) - 56, 0), width - 112),
              width: 112,
            }}
          >
            <strong className="text-sm tabular-nums text-foreground">
              {point.count.toLocaleString("en-GB")} <span className="font-normal text-muted">{unit}</span>
            </strong>
            <span className="text-muted">{dayLabel(point.day, true)}</span>
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {point ? `${dayLabel(point.day, true)}: ${point.count.toLocaleString("en-GB")} ${unit}` : ""}
        </p>
      </div>
      <figcaption className="text-xs text-muted">Per day, Lagos time. The left axis counts {unit}.</figcaption>
      <details className="text-xs">
        <summary className="cursor-pointer text-accent-700 underline-offset-2 hover:underline">Show as table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto border border-divider">
          <table className="w-full border-collapse text-left text-xs">
            <caption className="sr-only">{label}, per day</caption>
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                <th scope="col" className="px-2 py-1.5 font-medium">
                  Day
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {unit[0].toUpperCase() + unit.slice(1)}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.day} className="border-t border-hairline text-foreground">
                  <td className="px-2 py-1">{dayLabel(d.day, true)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{d.count.toLocaleString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
