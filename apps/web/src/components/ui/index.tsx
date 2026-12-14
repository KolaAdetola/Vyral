/**
 * Vywal's UI primitives, rebuilt from design/source/styles.css and app.dc.html. Built once and
 * reused (CLAUDE.md). Square "blueprint" components, Barlow type, tokens from globals.css only.
 * Mobile-first: every control is at least 44px tall. Native inputs keep their semantics.
 */
import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { Check, CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/** The four registration marks of a `.blueprint` frame (globals.css). */
export function Corners() {
  return (
    <>
      <i aria-hidden className="corner tl" />
      <i aria-hidden className="corner tr" />
      <i aria-hidden className="corner bl" />
      <i aria-hidden className="corner br" />
    </>
  );
}

// ── Buttons ────────────────────────────────────────────────────────────────

type Variant = "primary" | "secondary" | "danger" | "ghost";
const VARIANTS: Record<Variant, string> = {
  primary: "blueprint border-accent bg-accent text-background hover:bg-accent-600 active:bg-accent-700",
  secondary: "border-divider text-foreground hover:bg-foreground/7 active:bg-foreground/14",
  danger: "border-err bg-err text-background hover:opacity-90",
  ghost: "border-transparent px-step-1 text-accent hover:bg-accent/10 active:bg-accent/18",
};

export const buttonClass = (variant: Variant = "primary", extra?: string) =>
  cx(
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 border py-step-2 px-[calc(var(--spacing-step-3)*1.2)]",
    "font-heading text-[15px] font-semibold leading-tight no-underline",
    "disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
    VARIANTS[variant],
    extra,
  );

/** Primary buttons carry the blueprint corner marks, as in the design. */
export function Button({
  variant = "primary",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button className={buttonClass(variant, className)} {...props}>
      {variant === "primary" ? <Corners /> : null}
      {children}
    </button>
  );
}

/** A link styled as a button (navigation, OAuth start). */
export function ButtonLink({
  variant = "primary",
  className,
  children,
  href,
  ...rest
}: { variant?: Variant; className?: string; children: ReactNode; href: string } & Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "className"
>) {
  return (
    <a href={href} className={buttonClass(variant, className)} {...rest}>
      {variant === "primary" ? <Corners /> : null}
      {children}
    </a>
  );
}

// ── Layout ─────────────────────────────────────────────────────────────────

/** A blueprint section, the design's card for each block of a screen. */
export function Card({
  children,
  className,
  title,
  description,
  as: Tag = "section",
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
  description?: ReactNode;
  as?: "section" | "div";
} & Omit<HTMLAttributes<HTMLElement>, "title">) {
  return (
    <Tag className={cx("blueprint flex flex-col gap-4 p-4", className)} {...rest}>
      <Corners />
      {title || description ? (
        <div>
          {title ? <h4>{title}</h4> : null}
          {description ? <p className="text-[13px] text-muted">{description}</p> : null}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}

/** Screen title row: h1, a muted line under it, and an optional action on the right. */
export function PageHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>{title}</h1>
        {description ? <p className="text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Small uppercase label above a heading ("Step 2 of 3", "Legal", "How it works"). */
export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("text-xs uppercase tracking-[0.1em] text-accent-700", className)}>{children}</div>;
}

// ── Tags and status ────────────────────────────────────────────────────────

export type Tone = "neutral" | "accent" | "ok" | "warn" | "err" | "outline";
const TAG_TONES: Record<Tone, string> = {
  neutral: "bg-neutral-100 text-neutral-800",
  accent: "bg-accent-100 text-accent-800",
  ok: "bg-ok-bg text-ok",
  warn: "bg-warn-bg text-warn",
  err: "bg-err-bg text-err",
  outline: "border border-accent text-accent",
};

export function Badge({
  children,
  tone = "neutral",
  icon: Icon,
  spin,
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  icon?: LucideIcon;
  spin?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 px-2 py-[3px] text-xs font-medium whitespace-nowrap",
        TAG_TONES[tone],
        className,
      )}
    >
      {Icon ? <Icon size={14} aria-hidden className={spin ? "animate-spin" : undefined} /> : null}
      {children}
    </span>
  );
}

type AlertTone = "info" | "danger" | "success" | "warning";
const ALERT: Record<AlertTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: "bg-accent-100 text-accent-900", icon: "", Icon: Info },
  danger: { box: "bg-err-bg", icon: "text-err", Icon: CircleAlert },
  success: { box: "bg-ok-bg", icon: "text-ok", Icon: CircleCheck },
  warning: { box: "bg-warn-bg", icon: "text-warn", Icon: TriangleAlert },
};

/** The design's inline notice row: tinted background, coloured icon, optional bold lead-in and action. */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  icon,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  const t = ALERT[tone];
  const Icon = icon ?? t.Icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx("flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5 text-sm", t.box)}
    >
      <Icon size={18} aria-hidden className={cx("shrink-0", t.icon)} />
      <span className="min-w-0 flex-[1_1_180px] text-pretty">
        {title ? <strong className={t.icon}>{title} </strong> : null}
        {children}
      </span>
      {action}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="blueprint flex flex-col items-center gap-3 px-5 py-12 text-center">
      <Corners />
      {Icon ? <Icon size={32} aria-hidden className="text-accent-700" /> : null}
      <h3>{title}</h3>
      {children ? <p className="max-w-[320px] text-pretty text-muted">{children}</p> : null}
      {action}
    </div>
  );
}

export function Spinner({ label = "Loading", size = 18 }: { label?: string; size?: number }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
      <LoaderCircle size={size} aria-hidden className="animate-spin text-accent" />
      {label}
    </span>
  );
}

/** Pulsing placeholder block for loading states. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse bg-surface", className)} />;
}

// ── Platforms and people ───────────────────────────────────────────────────

export type PlatformKey = "YOUTUBE" | "TIKTOK" | "INSTAGRAM";
export const PLATFORM: Record<PlatformKey, { name: string; glyph: string; bg: string }> = {
  YOUTUBE: { name: "YouTube", glyph: "▶︎", bg: "bg-youtube" },
  TIKTOK: { name: "TikTok", glyph: "♪", bg: "bg-tiktok" },
  INSTAGRAM: { name: "Instagram", glyph: "◎", bg: "bg-instagram" },
};

/** The design's square platform mark (red play, black note, pink ring). */
export function PlatformMark({ platform, size = 20, className }: { platform: PlatformKey; size?: number; className?: string }) {
  const p = PLATFORM[platform];
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(platform === "YOUTUBE" ? size * 0.42 : size * 0.6) }}
      className={cx(
        "inline-flex shrink-0 items-center justify-center font-body leading-none text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.25)]",
        p.bg,
        className,
      )}
    >
      {p.glyph}
    </span>
  );
}

export const initials = (name: string) =>
  name
    .replace(/^@/, "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Square avatar: the platform picture when there is one, otherwise initials. */
export function Avatar({
  src,
  name,
  size = 40,
  platform,
}: {
  src?: string | null;
  name: string;
  size?: number;
  platform?: PlatformKey;
}) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- platform CDN avatars; no remote image config needed
        <img src={src} alt="" width={size} height={size} className="size-full object-cover" />
      ) : (
        <span
          aria-hidden
          className="inline-flex size-full items-center justify-center bg-accent-100 font-semibold text-accent-800"
          style={{ fontSize: Math.round(size * 0.36) }}
        >
          {initials(name)}
        </span>
      )}
      {platform ? (
        <span className="absolute -right-[5px] -bottom-[5px] inline-flex shadow-[0_0_0_2px_var(--color-background)]">
          <PlatformMark platform={platform} size={16} />
        </span>
      ) : null}
    </span>
  );
}

// ── Form fields ────────────────────────────────────────────────────────────

const fieldClass = cx(
  "w-full min-h-11 border border-divider bg-field px-2.5 py-1.5 text-[15px] text-foreground caret-accent",
  "placeholder:text-muted hover:border-foreground/45 focus-visible:border-accent focus-visible:outline-offset-0",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function Label({ htmlFor, children, className }: { htmlFor: string; children: ReactNode; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cx("block text-xs text-foreground/70", className)}>
      {children}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(fieldClass, props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(fieldClass, "min-h-[130px] resize-y px-3 py-2.5", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(fieldClass, "cursor-pointer", props.className)} />;
}

/** The design's square checkbox (accent fill, check mark) on a native input, with a 44px target. */
export function Checkbox({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cx("flex min-h-11 items-start gap-3 py-2.5", disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer")}
    >
      <span className="relative mt-px inline-flex size-5 shrink-0">
        <input
          id={id}
          type="checkbox"
          className="peer size-5 cursor-[inherit] appearance-none border-[1.5px] border-divider bg-transparent checked:border-accent checked:bg-accent"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <Check
          size={14}
          strokeWidth={2.5}
          aria-hidden
          className="pointer-events-none absolute top-[3px] left-[3px] text-background opacity-0 peer-checked:opacity-100"
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{label}</span>
        {hint ? <span className="text-[13px] text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/** The design's square switch (role="switch"), 44×24 track. */
export function Switch({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 cursor-pointer items-center gap-3 text-left disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span aria-hidden className={cx("relative h-6 w-11 shrink-0 transition-colors", checked ? "bg-accent" : "bg-divider")}>
        <span
          className={cx(
            "absolute top-[3px] left-[3px] size-[18px] bg-background transition-transform",
            checked ? "translate-x-5" : "translate-x-0",
          )}
        />
      </span>
      <span className="font-medium">{label}</span>
    </button>
  );
}
