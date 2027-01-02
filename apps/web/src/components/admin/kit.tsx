/**
 * The admin pages' shared pieces: formatting, the page header with its range filter, stat tiles,
 * meter lists, panels and tables. Server components; tokens only, square corners throughout.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ADMIN_RANGES, type AdminRange } from "@vywal/db";
import { cx, PLATFORM, type PlatformKey } from "@/components/ui";
import { RANGE_LABEL, RANGE_SHORT } from "@/lib/admin-data";

// ── Formatting ─────────────────────────────────────────────────────────────

export const int = (n: number) => n.toLocaleString("en-GB");
export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

export function ago(iso: string | null, now: string): string {
  if (!iso) return "Never";
  const mins = Math.round((Date.parse(now) - Date.parse(iso)) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

export function bytes(n: number | null): string {
  if (n === null) return "None yet";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

export function duration(s: number | null): string {
  if (s === null) return "None yet";
  if (s < 90) return `${s} s`;
  if (s < 90 * 60) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

export const platformName = (p: string) => PLATFORM[p as PlatformKey]?.name ?? p;
export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replaceAll("_", " ");

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// ── Page header ────────────────────────────────────────────────────────────

/** The range filter: links that keep the page and change only ?range=. */
export function RangeFilter({ range, path }: { range: AdminRange; path: string }) {
  return (
    <nav aria-label="Date range" className="flex border border-divider">
      {ADMIN_RANGES.map((r) => (
        <Link
          key={r}
          href={`${path}?range=${r}`}
          aria-current={r === range ? "true" : undefined}
          aria-label={RANGE_LABEL[r]}
          className={cx(
            "inline-flex min-h-11 min-w-12 flex-1 items-center justify-center px-3 text-sm no-underline sm:flex-none",
            r === range ? "bg-accent-100 font-semibold text-accent-900" : "text-muted hover:bg-foreground/4 hover:text-foreground",
          )}
        >
          {RANGE_SHORT[r]}
        </Link>
      ))}
    </nav>
  );
}

export function AdminPageHeader({
  title,
  description,
  range,
  path,
  actions,
}: {
  title: string;
  description?: ReactNode;
  /** Pages whose numbers follow the range show the filter; the rest leave it out. */
  range?: AdminRange;
  path: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        {/* On phones the top bar already names the page. */}
        <h1 className="text-[30px] max-md:sr-only md:text-[36px]">{title}</h1>
        {description ? <p className="text-sm text-pretty text-muted">{description}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        {range ? <RangeFilter range={range} path={path} /> : null}
      </div>
    </div>
  );
}

// ── Blocks ─────────────────────────────────────────────────────────────────

/** A stat tile: the label in sentence case, the number, and an optional line under it. */
export function Stat({
  label,
  value,
  hint,
  icon: Icon,
  iconClass,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  iconClass?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-[1_1_150px] flex-col gap-1.5 bg-surface p-3.5", className)}>
      <dt className="flex items-center gap-1.5 text-[13px] text-muted">
        {Icon ? <Icon size={15} aria-hidden className={cx("shrink-0", iconClass)} /> : null}
        {label}
      </dt>
      <dd className="text-[26px] leading-none font-semibold text-foreground tabular-nums">{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

/** A row of stat tiles that wraps; the last row stretches, so there's never an empty cell. */
export function Stats({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cx("flex flex-wrap gap-px border border-divider bg-divider", className)}>{children}</dl>;
}

/** One row per item: its name, a bar against the whole, and the figure. The bar never carries the number alone. */
export function MeterList({
  rows,
  label,
  empty = "Nothing in this range yet.",
}: {
  rows: { name: string; value: number; of: number; figure: string }[];
  label: string;
  empty?: string;
}) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(84px,auto)_1fr_auto] items-center gap-3 text-sm">
          <span>{r.name}</span>
          <span
            role="meter"
            aria-label={r.name}
            aria-valuemin={0}
            aria-valuemax={r.of}
            aria-valuenow={r.value}
            aria-valuetext={r.figure}
            className="block h-2 bg-accent-100"
          >
            <span className="block h-full bg-accent" style={{ width: `${r.of ? Math.min(100, (r.value / r.of) * 100) : 0}%` }} />
          </span>
          <span className="text-right tabular-nums">{r.figure}</span>
        </li>
      ))}
    </ul>
  );
}

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("flex min-w-0 flex-col gap-3 border border-divider p-4", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-[19px]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A plain table in a scrolling frame: header row, hairlines between rows. */
export function Table({
  caption,
  columns,
  children,
  minWidth = 560,
}: {
  caption: string;
  columns: { label: string; align?: "right" }[];
  children: ReactNode;
  minWidth?: number;
}) {
  return (
    <div className="relative overflow-x-auto border border-divider">
      <table className="w-full border-collapse text-left text-sm" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-divider text-[13px] text-muted">
          <tr>
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className={cx("px-3 py-2.5 font-medium whitespace-nowrap", c.align === "right" && "text-right")}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export const td = "px-3 py-2 align-middle";
export const tr = "border-b border-hairline last:border-b-0";
