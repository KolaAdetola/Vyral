import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@vywal/db";
import { HomeLink } from "@/components/brand";
import { Kicker, Skeleton } from "@/components/ui";
import { WorkspaceForm } from "@/components/workspace-form";
import { auth } from "@/lib/auth";
import { prismaMemberships } from "@/lib/context";
import { resolveContext } from "@/lib/permissions";

export const metadata: Metadata = { title: "Create your workspace · Vywal" };

/** Only for a signed-in user with no workspace yet; everyone else is sent where they belong. */
async function Gate() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login?next=/welcome");
  if (await resolveContext(userId, prismaMemberships)) redirect("/app");
  // A session from before the account was deleted (say, on another device): sign in again.
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) redirect("/login");
  return <WorkspaceForm />;
}

/** Step 1 of first run (design/source/app.dc.html, s.createws). */
export default function WelcomePage() {
  return (
    <div className="flex flex-1 flex-col px-5 py-6">
      <HomeLink className="self-start" />
      <main className="my-auto flex w-full max-w-[460px] flex-col gap-5 self-center py-7">
        <div aria-hidden className="grid grid-cols-3 gap-1.5">
          <span className="h-[3px] bg-accent" />
          <span className="h-[3px] bg-divider" />
          <span className="h-[3px] bg-divider" />
        </div>
        <div>
          <Kicker className="mb-1.5">Step 1 of 3 · Workspace</Kicker>
          <h1 className="mb-1.5 text-[34px] md:text-[34px]">Create your first workspace</h1>
          <p className="text-muted">
            A workspace holds videos, connected accounts and team members. Make one per brand or client.
          </p>
        </div>
        <Suspense fallback={<Skeleton className="h-[320px]" />}>
          <Gate />
        </Suspense>
      </main>
    </div>
  );
}
