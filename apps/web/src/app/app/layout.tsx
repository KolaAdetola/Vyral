import Link from "next/link";
import { cache, Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { Plus, Unlink } from "lucide-react";
import { prisma, workspaceDb } from "@vywal/db";
import { getCurrentContext } from "@/lib/context";
import { getWorkspaceUsage } from "@/lib/billing";
import { signOutAction } from "@/lib/sign-out";
import { PostsLeftCard } from "@/components/posts-left-card";
import { ProfileMenu } from "@/components/profile-menu";
import { BottomNav, BottomNavLinks, SideNav, SideNavLinks } from "@/components/app-nav";
import { HomeLink } from "@/components/brand";
import { Avatar, buttonClass, PLATFORM, Skeleton, type PlatformKey } from "@/components/ui";

const ROLE_LABEL = { ADMIN: "Admin", EDITOR: "Editor", VIEWER: "Viewer" } as const;

/** One read per request, shared by the shell's Suspense parts. */
const loadShell = cache(async () => {
  // Per request: Auth.js reads the session with crypto, which Next refuses while prerendering.
  await connection();
  const ctx = await getCurrentContext();
  // User and Workspace are not tenant tables; the ids come from the verified context.
  const [user, workspace, broken] = await Promise.all([
    prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true, name: true, image: true } }),
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
    workspaceDb(ctx.workspaceId).socialAccount.findFirst({
      where: { status: { in: ["EXPIRED", "REVOKED"] } },
      select: { platform: true, displayName: true },
    }),
  ]);
  return {
    userName: user?.name ?? user?.email ?? "You",
    email: user?.email ?? "",
    image: user?.image ?? null,
    workspaceName: workspace?.name ?? "Workspace",
    role: ROLE_LABEL[ctx.role],
    broken,
  };
});

const loadUsage = cache(async () => {
  await connection();
  return getWorkspaceUsage(await getCurrentContext());
});

async function SidebarUsage() {
  return <PostsLeftCard usage={await loadUsage()} />;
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

/** The profile tile and menu. On phones the menu also carries the workspace and posts left. */
async function Profile() {
  const [s, usage] = await Promise.all([loadShell(), loadUsage()]);
  return (
    <ProfileMenu
      name={s.userName}
      email={s.email}
      image={s.image}
      planName={usage.plan.name}
      signOutAction={signOutAction}
      mobileExtra={
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2.5 px-1">
            <Avatar name={s.workspaceName} size={28} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold">{s.workspaceName}</span>
              <span className="text-xs text-muted">{s.role}</span>
            </span>
          </div>
          <PostsLeftCard usage={usage} />
        </div>
      }
    />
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

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1">
      <a
        href="#main"
        className={buttonClass(
          "secondary",
          "fixed top-2 left-2 z-[60] -translate-y-24 bg-background focus-visible:translate-y-0 motion-safe:transition-transform",
        )}
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col gap-1 border-r border-divider px-3.5 py-5 min-[760px]:flex">
        <HomeLink className="mx-0.5 mb-4 self-start" />
        <Suspense fallback={<SideNavLinks />}>
          <SideNav />
        </Suspense>
        <div className="flex-1" />
        <Suspense fallback={<Skeleton className="h-[104px]" />}>
          <SidebarUsage />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[60px] shrink-0 items-center gap-3 border-b border-divider bg-background px-4 min-[760px]:h-[76px] md:px-8">
          <div className="hidden min-w-0 min-[760px]:block">
            <Suspense fallback={<Skeleton className="h-11 w-44" />}>
              <WorkspaceBadge />
            </Suspense>
          </div>
          <div className="flex-1" />
          {/* Phones have New in the bottom bar, so the top bar there shows only the profile tile. */}
          <div className="hidden min-[760px]:block">
            <Link href="/app/posts/new" className={buttonClass("primary", "rounded-[10px]")}>
              <Plus size={18} aria-hidden />
              New post
            </Link>
          </div>
          <Suspense fallback={<Skeleton className="h-11 w-32" />}>
            <Profile />
          </Suspense>
        </header>
        <Suspense fallback={null}>
          <AccountBanner />
        </Suspense>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col gap-5 px-4 pt-5 pb-10 outline-none md:px-8 md:pt-7"
        >
          {children}
        </main>
        <Suspense fallback={<BottomNavLinks />}>
          <BottomNav />
        </Suspense>
      </div>
    </div>
  );
}
