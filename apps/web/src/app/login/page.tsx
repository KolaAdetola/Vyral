import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { signIn } from "@/lib/auth";
import { devLoginEnabled, googleSignInConfigured } from "@/lib/auth";
import { HomeLink } from "@/components/brand";
import { Alert, Button, Input, Label, PlatformMark, Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Log in · Vywal" };

/** Only same-site paths inside the app, so ?next= can't be used as an open redirect. */
function safeNext(value: unknown): string {
  return typeof value === "string" && /^\/app(\/[\w\-/]*)?$/.test(value) ? value : "/app";
}

const ERRORS: Record<string, string> = {
  AccessDenied: "That account can't sign in. Use a Google account with a verified email.",
  CredentialsSignin: "No user with that email. Run pnpm db:seed, then use a seeded email.",
  Configuration: "Sign-in isn't configured on this server yet.",
};

async function signInWithGoogle(formData: FormData) {
  "use server";
  await signIn("google", { redirectTo: safeNext(formData.get("next")) });
}

async function signInDev(formData: FormData) {
  "use server";
  await signIn("dev-login", {
    email: String(formData.get("email") ?? ""),
    redirectTo: safeNext(formData.get("next")),
  });
}

function Divider({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3 text-[13px] text-muted">
      <span className="h-px flex-1 bg-divider" />
      {children}
      <span className="h-px flex-1 bg-divider" />
    </div>
  );
}

async function SignInOptions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const params = await searchParams;
  const next = safeNext(params.next);
  const error = typeof params.error === "string" ? (ERRORS[params.error] ?? "Sign-in failed. Try again.") : null;
  const google = googleSignInConfigured();
  const dev = devLoginEnabled();

  return (
    <>
      {params.deleted === "1" ? (
        <Alert tone="success">Your Vywal account and its data were deleted.</Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {google ? (
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="secondary" className="w-full gap-2.5">
            <span aria-hidden className="font-body text-base leading-none font-bold text-google">
              G
            </span>
            Continue with Google
          </Button>
        </form>
      ) : null}

      {dev ? (
        <form action={signInDev} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <Divider>or, on this computer only</Divider>
          <div className="flex flex-col gap-[5px]">
            <Label htmlFor="email">Email of a seeded user</Label>
            <Input id="email" name="email" type="email" required defaultValue="kola@example.com" autoComplete="email" />
            <p className="text-xs text-muted">Dev sign-in. Try kola@example.com, femi@example.com or manager@example.com.</p>
          </div>
          <Button type="submit" variant="secondary" className="w-full">
            Sign in as this user
          </Button>
        </form>
      ) : null}

      {!google && !dev ? (
        <Alert tone="warning">
          No sign-in method is set up. Add AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET, or AUTH_DEV_LOGIN=true for local
          development.
        </Alert>
      ) : null}
    </>
  );
}

/** design/source/app.dc.html sign-up: brand panel beside the form on desktop; on phones the form first, then a compact panel. */
export default function LoginPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <div className="hidden flex-1 flex-col bg-field p-12 text-paper md:flex">
        <HomeLink size="lg" className="self-start" />
        <div className="my-auto flex max-w-[440px] flex-col gap-5">
          <h2 className="text-[56px] leading-none tracking-[-0.02em]">
            Upload once.
            <br />
            Post everywhere.
            <br />
            Track it all.
          </h2>
          <p className="text-[17px] opacity-85">
            Publish one video to YouTube and TikTok, then see how each post performs, from one place.
          </p>
          <div className="flex items-center gap-4 text-sm">
            <span className="inline-flex items-center gap-2">
              <PlatformMark platform="YOUTUBE" size={20} />
              YouTube
            </span>
            <span className="inline-flex items-center gap-2">
              <PlatformMark platform="TIKTOK" size={20} />
              TikTok
            </span>
            <span className="opacity-70">Instagram next</span>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 py-6">
        <HomeLink className="self-start md:hidden" />
        <main className="my-auto flex w-full max-w-[400px] flex-col gap-[18px] self-center py-7">
          <div>
            <h1 className="mb-1 text-[34px]">Log in or create your account</h1>
            <p className="text-muted">Free to start. No card needed.</p>
          </div>
          <Suspense fallback={<Skeleton className="h-11" />}>
            <SignInOptions searchParams={props.searchParams} />
          </Suspense>
          <p className="text-[13px] text-muted">
            By continuing you agree to the{" "}
            <Link href="/terms" className="text-accent-700">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-accent-700">
              Privacy Policy
            </Link>
            .
          </p>
        </main>
      </div>

      <section aria-label="About Vywal" className="flex flex-col gap-3 bg-field px-5 pt-7 pb-9 text-paper md:hidden">
        <p className="font-heading text-[30px] leading-none font-semibold tracking-[-0.02em]">
          Upload once. Post everywhere. Track it all.
        </p>
        <p className="text-[15px] opacity-85">Publish one video to YouTube and TikTok, then see how each post performs.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-2">
            <PlatformMark platform="YOUTUBE" size={20} />
            YouTube
          </span>
          <span className="inline-flex items-center gap-2">
            <PlatformMark platform="TIKTOK" size={20} />
            TikTok
          </span>
          <span className="opacity-70">Instagram next</span>
        </div>
      </section>
    </div>
  );
}
