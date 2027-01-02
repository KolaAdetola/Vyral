/**
 * The one layout every /admin page shares. Desktop: a fixed 232px sidebar (logo + Admin, the seven
 * sections, Back to app and the admin's avatar). Phones: a top bar with the logo and the page
 * title, and a bottom tab bar that respects the home-indicator inset.
 *
 * Access: src/proxy.ts answers 404 to anyone not in ADMIN_EMAILS before this renders, and every
 * page, action and data call checks again on the server. Nothing here is shown to anyone else.
 */
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@vywal/db";
import { AdminSideNav, AdminSideNavLinks, AdminTabs, AdminTabsLinks, AdminTitle } from "@/components/admin/admin-nav";
import { HomeLink, VywalMark } from "@/components/brand";
import { Avatar, buttonClass, Skeleton } from "@/components/ui";
import { requireAdmin } from "@/lib/admin";

export const metadata: Metadata = { title: "Admin · Vywal", robots: { index: false, follow: false } };
// Lets the tab bar sit above the iPhone home indicator (env(safe-area-inset-bottom)). Admin pages only.
export const viewport: Viewport = { viewportFit: "cover" };

async function AdminTile() {
  const email = await requireAdmin();
  // User isn't a tenant table; the email comes from the verified session.
  const user = await prisma.user.findUnique({ where: { email }, select: { name: true, image: true } });
  const name = user?.name || email;
  return (
    <div className="flex min-w-0 items-center gap-2.5 border border-divider p-2">
      <Avatar name={name} src={user?.image} size={32} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-sm font-semibold">{name}</span>
        <span className="text-xs text-muted">Admin</span>
      </span>
    </div>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className={buttonClass(
          "secondary",
          "fixed top-2 left-2 z-[60] -translate-y-24 bg-background focus-visible:translate-y-0 motion-safe:transition-transform",
        )}
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[232px] flex-col gap-1 overflow-y-auto border-r border-divider bg-background px-3.5 py-5 md:flex">
        <div className="mx-0.5 mb-4 flex items-center gap-2.5">
          <HomeLink />
          <span className="border-l border-divider pl-2.5 text-sm text-muted">Admin</span>
        </div>
        <Suspense fallback={<AdminSideNavLinks />}>
          <AdminSideNav />
        </Suspense>
        <div className="flex-1" />
        <Link
          href="/app"
          className="flex min-h-[42px] items-center gap-3 px-2.5 text-muted no-underline hover:bg-foreground/4 hover:text-foreground"
        >
          <ArrowLeft size={18} aria-hidden />
          Back to app
        </Link>
        <Suspense fallback={<Skeleton className="h-[50px]" />}>
          <AdminTile />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col md:pl-[232px]">
        <header className="sticky top-0 z-30 flex h-[56px] shrink-0 items-center gap-3 border-b border-divider bg-background px-4 md:hidden">
          <Link href="/admin" aria-label="Admin overview" className="-ml-1 inline-flex size-11 shrink-0 items-center justify-center">
            <VywalMark size={26} className="text-mark" />
          </Link>
          <Suspense fallback={<span className="text-[17px] font-semibold">Admin</span>}>
            <AdminTitle />
          </Suspense>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[1184px] flex-1 flex-col gap-5 px-4 pt-5 pb-[calc(84px+env(safe-area-inset-bottom))] outline-none md:gap-6 md:px-8 md:pt-8 md:pb-12"
        >
          {children}
        </main>
        <Suspense fallback={<AdminTabsLinks />}>
          <AdminTabs />
        </Suspense>
      </div>
    </div>
  );
}
