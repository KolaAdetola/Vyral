import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { Suspense } from "react";
import { signIn } from "@/lib/auth";
import { devLoginEnabled, googleSignInConfigured } from "@/lib/auth";
import { Alert, Button, Card, Input, Label, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in · Vywal" };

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

async function SignInOptions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const params = await searchParams;
  const next = safeNext(params.next);
  const error = typeof params.error === "string" ? (ERRORS[params.error] ?? "Sign-in failed. Try again.") : null;
  const google = googleSignInConfigured();
  const dev = devLoginEnabled();

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {google ? (
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" className="w-full">
            Continue with Google
          </Button>
        </form>
      ) : null}

      {dev ? (
        <form action={signInDev} className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4">
          <input type="hidden" name="next" value={next} />
          <p className="text-sm text-muted">
            Dev sign-in (local only). Seeded users: kola@example.com, femi@example.com, manager@example.com.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required defaultValue="kola@example.com" autoComplete="email" />
          </div>
          <Button type="submit" variant="secondary">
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
    </div>
  );
}

export default function LoginPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/brand/vywal-icon.svg" alt="" width={56} height={56} priority />
        <h1 className="text-2xl font-semibold">Sign in to Vywal</h1>
        <p className="text-sm text-muted">Upload once. Publish to TikTok and YouTube. Track it all in one place.</p>
      </div>
      <Card>
        <Suspense
          fallback={
            <div className="flex justify-center py-6">
              <Spinner label="Loading sign-in options" />
            </div>
          }
        >
          <SignInOptions searchParams={props.searchParams} />
        </Suspense>
      </Card>
    </main>
  );
}
