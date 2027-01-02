import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { signIn } from "@/lib/auth";
import { devLoginEnabled, googleSignInConfigured } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { inviteCodeSchema } from "@vywal/shared";
import { INVITE_COOKIE, INVITE_COOKIE_MAX_AGE, inviteOnly } from "@/lib/invites";
import { HomeLink } from "@/components/brand";
import { InviteOnlyNotice } from "@/components/invite-only-notice";
import { ForgotPasswordForm, LogInForm, SignUpForm } from "@/components/auth-forms";
import { Alert, Button, cx, Input, Label, PlatformMark, Skeleton } from "@/components/ui";
import { forgotPasswordAction, logInAction, resendVerificationAction, signUpAction } from "./actions";

export const metadata: Metadata = { title: "Log in · Vywal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type Mode = "login" | "signup" | "forgot";

const modeOf = (v: unknown): Mode => (v === "signup" || v === "forgot" ? v : "login");

/** ?error= codes from Auth.js redirects (the Google flow). Password errors show inline instead. */
const ERRORS: Record<string, string> = {
  AccessDenied: "That account can't sign in. Use a Google account with a verified email.",
  CredentialsSignin: "Email or password is incorrect.",
  Configuration: "Sign-in isn't configured on this server yet.",
};

async function signInWithGoogle(formData: FormData) {
  "use server";
  // An invite code rides along to Google and back in an HttpOnly cookie (auth.ts reads it).
  const invite = inviteCodeSchema.safeParse(formData.get("invite"));
  if (invite.success) {
    (await cookies()).set(INVITE_COOKIE, invite.data, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: INVITE_COOKIE_MAX_AGE,
    });
  }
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

/** "Log in" / "Create account": the same page, switched by ?mode=, so each is linkable and Back works. */
function ModeTabs({ mode, next, invite }: { mode: Mode; next: string; invite?: string }) {
  const href = (m: Mode) => {
    const q = new URLSearchParams();
    if (m === "signup") q.set("mode", "signup");
    if (next !== "/app") q.set("next", next);
    if (invite) q.set("invite", invite);
    const s = q.toString();
    return s ? `/login?${s}` : "/login";
  };
  const tabs = [
    { label: "Log in", mode: "login" as const, href: href("login") },
    { label: "Create account", mode: "signup" as const, href: href("signup") },
  ];
  return (
    <nav aria-label="Log in or create an account" className="grid grid-cols-2 border-b border-divider">
      {tabs.map((t) => {
        const current = t.mode === mode;
        return (
          <Link
            key={t.mode}
            href={t.href}
            aria-current={current ? "page" : undefined}
            className={cx(
              "-mb-px inline-flex min-h-11 items-center justify-center border-b-2 font-heading text-[17px] font-semibold no-underline transition-colors duration-150",
              current ? "border-accent text-foreground" : "border-transparent text-muted hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

function GoogleButton({ next, invite }: { next: string; invite?: string }) {
  return (
    <form action={signInWithGoogle}>
      <input type="hidden" name="next" value={next} />
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}
      <Button type="submit" variant="secondary" className="w-full gap-2.5">
        <span aria-hidden className="font-body text-base leading-none font-bold text-google">
          G
        </span>
        Continue with Google
      </Button>
    </form>
  );
}

/** Google first, then "or with email" (the design's sign-up order). Nothing when Google isn't configured. */
function GoogleOption({ next, invite }: { next: string; invite?: string }) {
  if (!googleSignInConfigured()) return null;
  return (
    <>
      <GoogleButton next={next} invite={invite} />
      <Divider>or with email</Divider>
    </>
  );
}

function DevSignIn({ next }: { next: string }) {
  return (
    <details className="group border border-dashed border-divider">
      <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-[13px] text-muted hover:text-foreground">
        Dev sign-in, on this computer only
      </summary>
      <form action={signInDev} className="flex flex-col gap-3 border-t border-dashed border-divider p-3">
        <input type="hidden" name="next" value={next} />
        <div className="flex flex-col gap-[5px]">
          <Label htmlFor="dev-email">Email of a seeded user</Label>
          <Input id="dev-email" name="email" type="email" required defaultValue="kola@example.com" autoComplete="off" />
          <p className="text-xs text-muted">Try kola@example.com, femi@example.com or manager@example.com.</p>
        </div>
        <Button type="submit" variant="secondary" className="w-full">
          Sign in as this user
        </Button>
      </form>
    </details>
  );
}

/** One-off notices from redirects: verify link, reset done, account deleted, Auth.js errors. */
function Notices({ params }: { params: Record<string, string | string[] | undefined> }) {
  if (params.error === "InviteOnly") return <InviteOnlyNotice />;
  const error = typeof params.error === "string" ? (ERRORS[params.error] ?? "Sign-in failed. Try again.") : null;
  return (
    <>
      {params.deleted === "1" ? <Alert tone="success">Your Vywal account and its data were deleted.</Alert> : null}
      {params.verified === "1" ? <Alert tone="success">Email verified. Log in to continue.</Alert> : null}
      {params.verify === "expired" ? (
        <Alert tone="danger">That verify link has expired or was already used. Log in and we&apos;ll send you a new one.</Alert>
      ) : null}
      {params.reset === "1" ? <Alert tone="success">Password saved. Log in with your new password.</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </>
  );
}

const TERMS = (
  <p className="text-[13px] text-muted">
    By continuing you agree to the{" "}
    <Link href="/terms" className="text-accent-700 hover:text-accent">
      Terms
    </Link>{" "}
    and{" "}
    <Link href="/privacy" className="text-accent-700 hover:text-accent">
      Privacy Policy
    </Link>
    .
  </p>
);

function Intro({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h1 className="mb-1 text-[34px]">{title}</h1>
      <p className="text-muted">{children}</p>
    </div>
  );
}

async function AuthContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const mode = modeOf(params.mode);
  const next = safeNext(params.next);
  const parsedInvite = inviteCodeSchema.safeParse(params.invite);
  const invite = parsedInvite.success ? parsedInvite.data : undefined;
  const gated = inviteOnly();

  if (mode === "forgot") {
    return (
      <>
        <Notices params={params} />
        <ForgotPasswordForm action={forgotPasswordAction} />
      </>
    );
  }

  return (
    <>
      <ModeTabs mode={mode} next={next} invite={invite} />
      {mode === "signup" ? (
        <SignUpForm
          action={signUpAction}
          resendAction={resendVerificationAction}
          next={next}
          invite={invite}
          intro={
            <>
              <Intro title={invite ? "Your invite is ready" : "Create your account"}>
                {invite ? "Create your account with Google or email. " : ""}Free during the beta. No card needed.
              </Intro>
              <Notices params={params} />
              {gated && !invite && params.error !== "InviteOnly" ? (
                <p className="text-sm text-pretty text-muted">
                  Vywal is invite-only right now. Use the link in your invite email, or the address it was sent to.{" "}
                  <Link href="/#join" className="text-accent-700 hover:text-accent">
                    Join the waitlist
                  </Link>{" "}
                  if you haven&apos;t yet.
                </p>
              ) : null}
            </>
          }
          google={<GoogleOption next={next} invite={invite} />}
        />
      ) : (
        <div className="flex flex-col gap-[18px]">
          <Intro title="Welcome back">Log in to post and track your videos.</Intro>
          <Notices params={params} />
          <GoogleOption next={next} />
          <LogInForm action={logInAction} next={next} />
          {devLoginEnabled() ? <DevSignIn next={next} /> : null}
        </div>
      )}
      {TERMS}
    </>
  );
}

function PlatformRow() {
  return (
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
  );
}

/**
 * design/source/app.dc.html sign-up: the brand panel beside the form on desktop. On phones the form
 * comes first and the panel follows it, compact, so nobody scrolls past marketing to log in.
 */
export default function LoginPage(props: { searchParams: SearchParams }) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <div className="hidden flex-1 flex-col bg-panel p-12 text-on-panel md:flex">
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
          <PlatformRow />
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 py-6">
        <HomeLink className="self-start md:hidden" />
        <main className="my-auto flex w-full max-w-[400px] flex-col gap-[18px] self-center py-7">
          <Suspense fallback={<Skeleton className="h-[420px]" />}>
            <AuthContent searchParams={props.searchParams} />
          </Suspense>
        </main>
      </div>

      <section aria-label="About Vywal" className="flex flex-col gap-3 bg-panel px-5 pt-7 pb-9 text-on-panel md:hidden">
        <p className="font-heading text-[30px] leading-none font-semibold tracking-[-0.02em]">
          Upload once. Post everywhere. Track it all.
        </p>
        <p className="text-[15px] opacity-85">Publish one video to YouTube and TikTok, then see how each post performs.</p>
        <PlatformRow />
      </section>
    </div>
  );
}
