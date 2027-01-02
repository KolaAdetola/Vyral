import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@vywal/db";
import { auth, signOut } from "@/lib/auth";
import { getCurrentContext } from "@/lib/context";
import { deleteAccount, previewDeletion } from "@/lib/account-deletion";
import { DeleteAccountButton } from "@/components/delete-account";
import { ThemeSettings } from "@/components/theme-settings";
import { EmailUpdates } from "./email-updates";
import { Alert, Card, PageHeader, Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Settings · Vywal" };

const TITLE = "Settings";
const DESCRIPTION = "Your account and your data.";

async function deleteMyAccount(formData: FormData): Promise<{ error: string } | void> {
  "use server";
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { error: "Sign in to continue." };
  const result = await deleteAccount(userId, String(formData.get("confirmEmail") ?? ""));
  if (!result.ok) return { error: result.error };
  await signOut({ redirectTo: "/login?deleted=1" });
}

const linkClass = "text-accent-700 hover:text-accent";

async function SettingsContent() {
  const ctx = await getCurrentContext();
  // User isn't a tenant table; the id comes from the verified session.
  const [user, plan] = await Promise.all([
    prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true, email: true, productUpdates: true } }),
    previewDeletion(ctx.userId),
  ]);
  if (!user) return null;

  return (
    <>
      <Card title="Your account">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted">Name</dt>
          <dd>{user.name ?? "Not set"}</dd>
          <dt className="text-muted">Email</dt>
          <dd className="break-all">{user.email}</dd>
        </dl>
      </Card>

      <Card title="Appearance" description="Dark is the default. Your choice follows you to every device you sign in on.">
        <ThemeSettings />
      </Card>

      <Card title="Email updates" description="Emails about your account, like sign-in links, always arrive. These are optional.">
        <EmailUpdates initial={user.productUpdates} />
      </Card>

      <Card title="Your data" description="What Vywal keeps, and how to remove it.">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>Your name and email, from Google sign-in.</li>
          <li>The videos you upload, and the captions and settings of each post.</li>
          <li>
            For each connected YouTube or TikTok account: its name and picture, encrypted keys that let Vywal post for
            you, and the views, likes and comments of posts made with Vywal.
          </li>
        </ul>
        <p className="text-sm">
          To remove Vywal&apos;s access to one platform, disconnect it on{" "}
          <Link href="/app/accounts" className={linkClass}>
            Connected accounts
          </Link>
          . The full details are in the{" "}
          <Link href="/privacy" className={linkClass}>
            privacy policy
          </Link>
          .
        </p>
      </Card>

      <Card title="Delete account" className="border-err/40">
        {plan.ok ? (
          <>
            <div className="text-sm">
              <p className="mb-1.5">Deleting your account permanently removes:</p>
              <ul className="flex list-disc flex-col gap-1.5 pl-5">
                <li>Your Vywal account and sign-in.</li>
                {plan.deleteWorkspaces.map((w) => (
                  <li key={w.id}>
                    The workspace “{w.name}”, with its videos, posts and stats, and Vywal&apos;s access to its
                    connected YouTube and TikTok accounts.
                  </li>
                ))}
              </ul>
              {plan.leave.length ? (
                <p className="mt-1.5 text-muted">
                  You&apos;ll also leave {plan.leave.length === 1 ? "a workspace" : `${plan.leave.length} workspaces`}{" "}
                  shared with others. Its videos and posts stay with that workspace.
                </p>
              ) : null}
              <p className="mt-1.5 text-muted">Posts already on YouTube or TikTok stay live. Delete them there.</p>
            </div>
            <DeleteAccountButton email={user.email} action={deleteMyAccount} />
          </>
        ) : (
          <Alert tone="warning">{plan.error}</Alert>
        )}
      </Card>
    </>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Suspense
        fallback={
          <>
            <Skeleton className="h-28" />
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </>
        }
      >
        <SettingsContent />
      </Suspense>
    </>
  );
}
