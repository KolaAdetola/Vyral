"use server";

/**
 * Server actions behind the log-in screen's email forms (components/auth-forms.tsx). Each re-runs
 * the shared Zod schema (CLAUDE.md rule 7) inside password-auth.ts and answers with a state for
 * useActionState. Passwords are never returned or logged; the email is returned only to refill
 * the field the user typed it in.
 */
import { AuthError } from "next-auth";
import { headers } from "next/headers";
import { after } from "next/server";
import { INVITE_ONLY_MESSAGE } from "@/components/invite-only-notice";
import { signIn, type PasswordSignInCode } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { safeNext } from "@/lib/safe-next";
import {
  defaultAuthDeps,
  requestPasswordReset,
  resendVerification,
  signUp,
  type AuthFailure,
  type FieldErrors,
} from "@/lib/password-auth";

export interface AuthFormState {
  /** Form-level message (generic by design). */
  error?: string;
  fieldErrors?: FieldErrors;
  /** Sign up / forgot: the email the link was sent to, for the "Check your email" screen. */
  sentTo?: string;
  /** Resend: shown under the button. */
  notice?: string;
  /** Sign up while INVITE_ONLY is on, with no invite: show the waitlist link with `error`. */
  inviteOnly?: boolean;
  /** Refill what was typed after a failed submit (React resets the form). Never the password. */
  email?: string;
  name?: string;
}

const LOGIN_ERRORS: Record<PasswordSignInCode, string> = {
  invalid: "Email or password is incorrect.",
  rate_limited: "Too many attempts. Wait 15 minutes, then try again.",
  unverified: "Verify your email to log in. We've sent a new link to your inbox (check spam too).",
};

function failure(f: AuthFailure): AuthFormState {
  switch (f.error) {
    case "invalid_input":
      return { fieldErrors: f.fieldErrors };
    case "rate_limited":
      return { error: "Too many attempts from here. Wait an hour, then try again." };
    case "email_failed":
      return { error: "We couldn't send the email just now. Try again in a few minutes." };
    case "invalid_token":
      return { error: "This link has expired or was already used." };
    case "invite_only":
      return { error: INVITE_ONLY_MESSAGE, inviteOnly: true };
  }
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "");
const ip = async () => clientIp(await headers());

export async function logInAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = field(form, "email");
  try {
    // Redirects on success (throws NEXT_REDIRECT, which must not be caught here).
    await signIn("password", { email, password: field(form, "password"), redirectTo: safeNext(form.get("next")) });
    return {};
  } catch (e) {
    if (e instanceof AuthError) {
      const code = (e as AuthError & { code?: string }).code as PasswordSignInCode | undefined;
      return { email, error: (code && LOGIN_ERRORS[code]) || "We couldn't log you in. Try again." };
    }
    throw e;
  }
}

export async function signUpAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const input = { name: field(form, "name"), email: field(form, "email"), password: field(form, "password") };
  try {
    const r = await signUp(defaultAuthDeps(), input, await ip(), form.get("invite") ?? undefined);
    return r.ok ? { sentTo: r.email } : { ...failure(r), email: input.email, name: input.name };
  } catch (e) {
    console.error("sign up failed", { error: e instanceof Error ? e.name : "unknown" });
    return { email: input.email, name: input.name, error: "Something went wrong on our side. Try again in a few minutes." };
  }
}

export async function resendVerificationAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const r = await resendVerification(defaultAuthDeps(), { email: field(form, "email") }, await ip());
  return r.ok ? { notice: "Sent. It can take a minute to arrive." } : failure(r);
}

export async function forgotPasswordAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = field(form, "email");
  // The email is looked up and sent after the response, so timing can't reveal whether it exists.
  const r = await requestPasswordReset(defaultAuthDeps(), { email }, await ip(), (work) =>
    after(() =>
      work().catch((e) => console.error("password reset email failed", { error: e instanceof Error ? e.name : "unknown" })),
    ),
  );
  return r.ok ? { sentTo: r.email } : { ...failure(r), email };
}
