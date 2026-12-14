import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { prisma } from "@vywal/db";
import { signOut } from "@/lib/auth";
import { getCurrentContext } from "@/lib/context";
import { buttonClass } from "@/components/ui";

const NAV = [
  { href: "/app/posts/new", label: "New post" },
  { href: "/app/accounts", label: "Accounts" },
];

async function doSignOut() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

/** Reads the session, so it streams in behind Suspense (Next 16 + Cache Components). */
async function UserMenu() {
  const ctx = await getCurrentContext();
  // User and Workspace are not tenant tables; the ids come from the verified context.
  const [user, workspace] = await Promise.all([
    prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true, name: true } }),
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
  ]);
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-xs leading-tight sm:block">
        <div className="font-medium text-foreground">{workspace?.name}</div>
        <div className="text-muted">{user?.name ?? user?.email}</div>
      </div>
      <form action={doSignOut}>
        <button type="submit" className={buttonClass("ghost")}>
          Sign out
        </button>
      </form>
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 px-4 py-2">
          <Link href="/app" className="flex min-h-11 items-center gap-2" aria-label="Vywal home">
            <Image src="/brand/vywal-icon.svg" alt="" width={32} height={32} />
            <span className="text-lg font-semibold tracking-tight">Vywal</span>
          </Link>
          <Suspense fallback={<div className="h-11 w-24" aria-hidden />}>
            <UserMenu />
          </Suspense>
        </div>
        <nav aria-label="Main" className="mx-auto flex w-full max-w-3xl gap-1 px-2 pb-1">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6">{children}</main>
    </div>
  );
}
