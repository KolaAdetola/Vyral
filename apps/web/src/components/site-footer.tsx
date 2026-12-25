import Link from "next/link";
import { LEGAL_OPERATOR } from "@/lib/site";

const LINK = "inline-flex min-h-11 items-center text-accent-700 hover:text-accent";

/**
 * Footer for the public marketing and legal pages only (landing, /privacy, /terms). Log in and the
 * signed-in app have none: they link to Terms and Privacy themselves, which TikTok's review checks.
 * The copyright line names the operator (LEGAL_OPERATOR in lib/site.ts).
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-divider">
      <div className="mx-auto flex w-full max-w-[1184px] flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-4 pb-6 text-[13px] text-muted md:px-8">
        <span>© 2026 {LEGAL_OPERATOR} (Vywal), Nigeria</span>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6">
          <Link href="/" className={LINK}>
            Home
          </Link>
          <Link href="/privacy" className={LINK}>
            Privacy policy
          </Link>
          <Link href="/terms" className={LINK}>
            Terms of service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
