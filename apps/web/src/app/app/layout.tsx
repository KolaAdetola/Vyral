import Link from "next/link";
import { cache, Suspense, type ReactNode } from "react";
import { LogOut, Plus, Settings, Unlink } from "lucide-react";
import { prisma, workspaceDb } from "@vywal/db";
import { signOut } from "@/lib/auth";
import { getCurrentContext } from "@/lib/context";
import { getWorkspaceUsage } from "@/lib/billing";
import { UsageChip, UsageMeter } from "@/components/usage-meter";
import { BottomNav, BottomNavLinks, SideNav, SideNavLinks } from "@/components/app-nav";
import { Wordmark } from "@/components/brand";
import { Avatar, buttonClass, Corners, PLATFORM, Skeleton, type PlatformKey } from "@/components/ui";

async function doSignOut() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

const ROLE_LABEL = { ADMIN: "Admin", EDITOR: "Editor", VIEWER: "Viewer" } as const;

/** One read per request, shared by the shell's Suspense parts. */
const loadShell = cache(async () => {
  const ctx = await getCurrentContext();
  // User and Workspace are not tenant tables; the ids come from the verified context.
  const [user, workspace, broken] = await Promise.all([
    prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true, name: true } }),
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
    workspaceDb(ctx.workspaceId).socialAccount.findFirst({
      where: { status: { in: ["EXPIRED", "REVOKED"] } },
      select: { platform: true, displayName: true },
    }),
  ]);
  return {
    userName: user?.name ?? user?.email ?? "You",
    email: user?.email ?? "",
    workspaceName: workspace?.name ?? "Workspace",
    role: ROLE_LABEL[ctx.role],
    broken,
  };
});

const loadUsage = cache(async () => getWorkspaceUsage(await getCurrentContext()));

async function SidebarUsage() {
  return <UsageMeter usage={await loadUsage()} />;
}

async function HeaderUsage() {
  return <UsageChip usage={await loadUsage()} />;
}

/** The design's workspace block in the header (no switcher yet: one workspace per user in the MVP). */
async function WorkspaceBadge() {
  const s = await loadShell();
  return (
    <div className="flex min-h-11 min-w-0 items-center gap-2.5 border border-divider py-1 pr-2.5 pl-1">
      <Avatar name={s.workspaceName} size={34} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="max-w-[170px] truncate text-sm font-semibold">{s.workspaceName}</span>
        <span className="text-xs text-muted">{s.role}</span>
      </span>
    </div>
  );
}

async function UserBlock() {
  const s = await loadShell();
  return (
    <div className="flex items-center gap-2.5 border-t border-divider p-2.5">
      <Avatar name={s.userName} size={32} />
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-sm font-medium">{s.userName}</span>
        <span className="truncate text-xs text-muted">{s.email}</span>
      </span>
    </div>
  );
}

/** The design's account banner: shown while a connected account needs reconnecting. */
async function AccountBanner() {
  const s = await loadShell();
  if (!s.broken) return null;
  const platform = PLATFORM[s.broken.platform as PlatformKey]?.name ?? s.broken.platform;
  return (
    <div role="alert" className="flex items-center gap-2.5 border-b border-divider bg-err-bg px-4 py-2.5 text-sm md:px-8">
      <Unlink size={18} aria-hidden className="shrink-0 text-err" />
      <span className="min-w-0 flex-1 text-pretty">
        {platform} {s.broken.displayName} is disconnected. Posts to it will fail until you reconnect.
      </span>
      <Link href="/app/accounts" className={buttonClass("secondary", "min-h-9 bg-background text-sm")}>
        Reconnect
      </Link>
    </div>
  );
}

function SignOutButton({ withLabel }: { withLabel?: boolean }) {
  return (
    <form action={doSignOut}>
      <button
        type="submit"
        aria-label={withLabel ? undefined : "Sign out"}
        className={
          withLabel
            ? "flex min-h-[42px] w-full cursor-pointer items-center gap-3 px-2.5 text-muted hover:text-foreground"
            : "inline-flex size-11 cursor-pointer items-center justify-center text-foreground hover:bg-accent/10"
        }
      >
        <LogOut size={withLabel ? 18 : 20} aria-hidden />
        {withLabel ? "Sign out" : null}
      </button>
    </form>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1">
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col gap-1 border-r border-divider px-3.5 py-5 md:flex">
        <Link href="/app" aria-label="Vywal library" className="px-2 pb-[18px] text-foreground no-underline">
          <Wordmark />
        </Link>
        <Link href="/app/posts/new" className={buttonClass("primary", "mb-3.5 w-full")}>
          <Corners />
          <Plus size={18} aria-hidden />
          New post
        </Link>
        <Suspense fallback={<SideNavLinks />}>
          <SideNav />
        </Suspense>
        <div className="flex-1" />
        <Suspense fallback={<Skeleton className="h-[62px]" />}>
          <SidebarUsage />
        </Suspense>
        <Link
          href="/app/settings"
          className="flex min-h-[42px] items-center gap-3 px-2.5 text-muted no-underline hover:text-foreground"
        >
          <Settings size={18} aria-hidden />
          Settings
        </Link>
        <SignOutButton withLabel />
        <Suspense fallback={<Skeleton className="h-[53px]" />}>
          <UserBlock />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-divider px-4 md:h-[68px] md:px-8">
          <Suspense fallback={<Skeleton className="h-11 w-44" />}>
            <WorkspaceBadge />
          </Suspense>
          <div className="flex-1" />
          <div className="flex items-center md:hidden">
            <Suspense fallback={null}>
              <HeaderUsage />
            </Suspense>
            <Link
              href="/app/settings"
              aria-label="Settings"
              className="inline-flex size-11 items-center justify-center text-foreground hover:bg-accent/10"
            >
              <Settings size={20} aria-hidden />
            </Link>
            <SignOutButton />
          </div>
        </header>
        <Suspense fallback={null}>
          <AccountBanner />
        </Suspense>
        <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col gap-5 px-4 pt-5 pb-10 md:px-8 md:pt-7">
          {children}
        </main>
        <Suspense fallback={<BottomNavLinks />}>
          <BottomNav />
        </Suspense>
      </div>
    </div>
  );
}
