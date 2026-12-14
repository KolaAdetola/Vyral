import Image from "next/image";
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
