import Image from "next/image";
import Link from "next/link";
import { cx } from "@/components/ui";

/** The design's wordmark (mark + condensed caps name), with the Vywal mark from assets/brand. */
export function Wordmark({ size = "md", className }: { size?: "md" | "lg"; className?: string }) {
  const px = size === "lg" ? 30 : 26;
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <Image src="/brand/vywal-mark.svg" alt="" width={px} height={px} priority />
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
