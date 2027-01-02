import Link from "next/link";
import { HomeLink } from "@/components/brand";
import { cx } from "@/components/ui";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/waitlist", label: "Waitlist" },
] as const;

/** The admin pages' top bar: the logo and the two admin sections. Only admins ever see it. */
export function AdminHeader({ current }: { current: (typeof LINKS)[number]["href"] }) {
  return (
    <header className="border-b border-divider">
      <div className="mx-auto flex h-[60px] max-w-[1184px] items-center gap-3 px-4 md:px-8">
        <HomeLink />
        <span className="text-sm text-muted">Admin</span>
        <nav aria-label="Admin" className="ml-auto flex items-center gap-1">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.href === current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center px-3 text-sm no-underline",
                l.href === current ? "font-semibold text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
