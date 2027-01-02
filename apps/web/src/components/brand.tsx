import Link from "next/link";
import { cx } from "@/components/ui";

/**
 * The Vywal V (assets/brand/vywal-mark-on-*.svg), drawn inline in the `mark` token: steel blue on
 * the dark theme, the darker #2c455d on the light one. Decorative: the name always sits beside it.
 */
export function VywalMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden focusable="false" className={cx("shrink-0 text-mark", className)}>
      <g transform="translate(0,13)" fill="currentColor">
        <path d="M155.5 177.0 L256 338 L356.5 177.0" fill="none" stroke="currentColor" strokeWidth="48" strokeLinejoin="miter" strokeMiterlimit="10" />
        <polygon points="110,104 202.8,154.5 114.6,209.6" />
        <polygon points="402,104 397.4,209.6 309.2,154.5" />
      </g>
    </svg>
  );
}

/** The design's wordmark (mark + condensed caps name). */
export function Wordmark({ size = "md", className }: { size?: "md" | "lg"; className?: string }) {
  const px = size === "lg" ? 30 : 26;
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <VywalMark size={px} />
      <span
        className={cx("font-heading leading-none font-semibold tracking-[0.02em]", size === "lg" ? "text-[22px]" : "text-[19px]")}
      >
        VYWAL
      </span>
    </span>
  );
}

/**
 * The wordmark as a link to the home page (log in, sign up, first run, the app). 44px tall target;
 * it takes the surrounding text colour, turns accent on hover, and shows the global :focus-visible ring.
 */
export function HomeLink({ size = "md", className }: { size?: "md" | "lg"; className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Vywal home"
      className={cx(
        "-mx-1.5 inline-flex min-h-11 items-center px-1.5 no-underline transition-colors duration-150 hover:text-accent",
        className,
      )}
    >
      <Wordmark size={size} />
    </Link>
  );
}
