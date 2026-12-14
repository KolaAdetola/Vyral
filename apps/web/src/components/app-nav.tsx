"use client";

/**
 * App navigation from design/source/app.dc.html: a sidebar list on desktop and a bottom bar on
 * phones. Only screens that exist are listed; Posts and Stats join when they are built.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Film, Link as LinkIcon, Plus, type LucideIcon } from "lucide-react";
import { cx } from "@/components/ui";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match: (path: string) => boolean;
}

const LIBRARY: NavItem = { href: "/app", label: "Library", icon: Film, match: (p) => p === "/app" };
const NEW: NavItem = { href: "/app/posts/new", label: "New", icon: Plus, match: (p) => p.startsWith("/app/posts") };
const ACCOUNTS: NavItem = {
  href: "/app/accounts",
  label: "Accounts",
  icon: LinkIcon,
  match: (p) => p.startsWith("/app/accounts"),
};

export function SideNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {[LIBRARY, ACCOUNTS].map((item) => {
        const on = item.match(path);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={cx(
              "flex min-h-[42px] items-center gap-3 px-2.5 no-underline",
              on
                ? "bg-accent/10 font-semibold text-foreground shadow-[inset_2px_0_0_var(--color-accent)]"
                : "text-muted hover:text-foreground",
            )}
          >
            <Icon size={18} aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="sticky bottom-0 z-30 grid h-16 grid-cols-3 border-t border-divider bg-background md:hidden"
    >
      {[LIBRARY, NEW, ACCOUNTS].map((item) => {
        const on = item.match(path);
        const isNew = item === NEW;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={cx(
              "flex flex-col items-center justify-center gap-[3px] text-[11px] no-underline",
              on ? "font-semibold text-foreground" : "text-muted",
              on && !isNew ? "shadow-[inset_0_2px_0_var(--color-accent)]" : "",
            )}
          >
            <span
              className={cx(
                "inline-flex items-center justify-center",
                isNew ? "size-10 bg-accent text-background" : "size-6",
              )}
            >
              <Icon size={20} aria-hidden />
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
