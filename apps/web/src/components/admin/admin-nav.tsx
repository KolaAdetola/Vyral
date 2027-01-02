"use client";

/**
 * Admin navigation. Desktop (md and up): a sidebar list. Phones: the page title in the top bar and
 * a bottom tab bar (Overview, Users, Posts, Emails, More), where More opens a sheet with Waitlist,
 * Usage, Health and Back to app. Every link keeps ?range= so the time range follows the admin
 * from page to page.
 *
 * The nav reads the URL, which isn't known while Next prerenders, so the layout wraps each piece in
 * <Suspense> and shows the *Links version (nothing highlighted, no range) as the fallback.
 */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ClipboardList,
  Gauge,
  LayoutDashboard,
  Mail,
  MoreHorizontal,
  Send,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cx } from "@/components/ui";

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const ADMIN_ITEMS: Item[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/waitlist", label: "Waitlist", icon: ClipboardList },
  { href: "/admin/posts", label: "Posts", icon: Send },
  { href: "/admin/usage", label: "Usage", icon: Gauge },
  { href: "/admin/health", label: "Health", icon: Activity },
  { href: "/admin/emails", label: "Emails", icon: Mail },
];

const byHref = (href: string) => ADMIN_ITEMS.find((i) => i.href === href)!;
const TABS = ["/admin", "/admin/users", "/admin/posts", "/admin/emails"].map(byHref);
const MORE = ["/admin/waitlist", "/admin/usage", "/admin/health"].map(byHref);

const RANGES = new Set(["7d", "30d", "90d", "all"]);

export function isActive(href: string, path: string): boolean {
  return href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`);
}

/** The page's title from its path, for the phone top bar. */
export function adminTitle(path: string): string {
  return [...ADMIN_ITEMS].reverse().find((i) => isActive(i.href, path))?.label ?? "Admin";
}

function useNav() {
  const path = usePathname() ?? "";
  const range = useSearchParams()?.get("range") ?? "";
  const withRange = (href: string) => (RANGES.has(range) ? `${href}?range=${range}` : href);
  return { path, withRange };
}

// ── Desktop sidebar ─────────────────────────────────────────────────────────

export function AdminSideNav() {
  const { path, withRange } = useNav();
  return <AdminSideNavLinks path={path} withRange={withRange} />;
}

export function AdminSideNavLinks({ path = "", withRange = (h: string) => h }: { path?: string; withRange?: (href: string) => string }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-0.5">
      {ADMIN_ITEMS.map((item) => {
        const on = isActive(item.href, path);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={withRange(item.href)}
            aria-current={on ? "page" : undefined}
            className={cx(
              "flex min-h-[42px] items-center gap-3 px-2.5 no-underline",
              on
                ? "bg-accent/10 font-semibold text-accent-700 shadow-[inset_2px_0_0_var(--color-accent)]"
                : "text-muted transition-colors duration-150 hover:bg-foreground/4 hover:text-foreground",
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

// ── Phones ─────────────────────────────────────────────────────────────────

export function AdminTitle() {
  return <span className="truncate text-[17px] font-semibold">{adminTitle(usePathname() ?? "")}</span>;
}

const tabClass = (on: boolean) =>
  cx(
    "flex min-h-14 flex-col items-center justify-center gap-[3px] text-[11px] no-underline",
    on ? "font-semibold text-accent-700 shadow-[inset_0_2px_0_var(--color-accent)]" : "text-muted",
  );

export function AdminTabs() {
  const { path, withRange } = useNav();
  return <AdminTabsLinks path={path} withRange={withRange} />;
}

export function AdminTabsLinks({ path = "", withRange = (h: string) => h }: { path?: string; withRange?: (href: string) => string }) {
  const [open, setOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const moreOn = MORE.some((m) => isActive(m.href, path));
  return (
    <>
      <nav
        aria-label="Admin"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-divider bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {TABS.map((item) => {
          const on = isActive(item.href, path);
          const Icon = item.icon;
          return (
            <Link key={item.href} href={withRange(item.href)} aria-current={on ? "page" : undefined} className={tabClass(on)}>
              <Icon size={20} aria-hidden />
              {item.label}
            </Link>
          );
        })}
        <button
          ref={moreButton}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className={cx(tabClass(moreOn), "cursor-pointer")}
        >
          <MoreHorizontal size={20} aria-hidden />
          More
        </button>
      </nav>
      <MoreSheet
        open={open}
        onClose={() => setOpen(false)}
        // Dismissed without choosing a page: back to More. iPhone Safari doesn't focus a tapped
        // button, so the dialog can't be relied on to restore focus by itself.
        onDismiss={() => {
          setOpen(false);
          moreButton.current?.focus();
        }}
        path={path}
        withRange={withRange}
      />
    </>
  );
}

/** The More sheet: a native <dialog> along the bottom edge. Escape, the backdrop and every link close it. */
function MoreSheet({
  open,
  onClose,
  onDismiss,
  path,
  withRange,
}: {
  open: boolean;
  onClose: () => void;
  onDismiss: () => void;
  path: string;
  withRange: (href: string) => string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Close the modal first: while it's open everything behind it is inert and can't take focus.
  const dismiss = () => {
    ref.current?.close();
    onDismiss();
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  // Navigating (including the back button) closes it.
  useEffect(() => {
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const rowClass = "flex min-h-12 items-center gap-3 px-4 no-underline";
  return (
    <dialog
      ref={ref}
      aria-label="More admin pages"
      onCancel={(e) => {
        // Escape: close through React so focus goes back to More.
        e.preventDefault();
        dismiss();
      }}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) dismiss();
      }}
      className="m-0 mt-auto w-full max-w-none border-t border-divider bg-background p-0 text-foreground backdrop:bg-neutral-100/55 md:hidden"
    >
      <div className="flex items-center justify-between border-b border-divider py-1 pr-1 pl-4">
        <h2 className="text-[19px]">More</h2>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="inline-flex size-11 cursor-pointer items-center justify-center hover:bg-accent/10"
        >
          <X size={20} aria-hidden />
        </button>
      </div>
      <ul className="flex flex-col py-1 pb-[calc(8px+env(safe-area-inset-bottom))]">
        {MORE.map((item) => {
          const on = isActive(item.href, path);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={withRange(item.href)}
                aria-current={on ? "page" : undefined}
                onClick={onClose}
                className={cx(
                  rowClass,
                  on ? "font-semibold text-accent-700 shadow-[inset_2px_0_0_var(--color-accent)]" : "text-foreground hover:bg-foreground/4",
                )}
              >
                <Icon size={18} aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
        <li className="mt-1 border-t border-divider pt-1">
          <Link href="/app" onClick={onClose} className={cx(rowClass, "text-muted hover:bg-foreground/4 hover:text-foreground")}>
            <ArrowLeft size={18} aria-hidden />
            Back to app
          </Link>
        </li>
      </ul>
    </dialog>
  );
}
