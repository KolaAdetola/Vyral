import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { TriangleAlert } from "lucide-react";
import { HomeLink } from "@/components/brand";
import { ResetPasswordForm } from "@/components/auth-forms";
import { ButtonLink, Skeleton } from "@/components/ui";
import { defaultAuthDeps, resetTokenIsValid } from "@/lib/password-auth";
import { resetPasswordAction } from "./actions";

// The token is in the URL: never send it on in a Referer.
export const metadata: Metadata = { title: "Choose a new password · Vywal", referrer: "no-referrer" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function ResetContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const token = (await searchParams).token;
  // Checked, not spent: the token is redeemed only when the new password is saved.
  if (typeof token !== "string" || !(await resetTokenIsValid(defaultAuthDeps(), token))) {
    return (
      <>
        <span className="inline-flex size-14 items-center justify-center bg-err-bg text-err">
          <TriangleAlert size={26} aria-hidden />
        </span>
        <div>
          <h1 className="mb-1.5 text-[34px]">This link has expired</h1>
          <p className="text-muted">Reset links work once and last 1 hour. Ask for a new one and use it soon after it arrives.</p>
        </div>
        <ButtonLink href="/login?mode=forgot" className="w-full">
          Send a new link
        </ButtonLink>
      </>
    );
  }
  return (
    <>
      <div>
        <h1 className="mb-1 text-[34px]">Choose a new password</h1>
        <p className="text-muted">You&apos;ll use it with your email to log in.</p>
      </div>
      <ResetPasswordForm action={resetPasswordAction} token={token} />
    </>
  );
}

/** From the reset email. Same shell as /welcome: wordmark, then one centered column. */
export default function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="flex flex-1 flex-col px-5 py-6">
      <HomeLink className="self-start" />
      <main className="my-auto flex w-full max-w-[400px] flex-col gap-[18px] self-center py-7">
        <Suspense fallback={<Skeleton className="h-[260px]" />}>
          <ResetContent searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
