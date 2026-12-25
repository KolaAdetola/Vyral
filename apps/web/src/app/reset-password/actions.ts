"use server";

import { redirect } from "next/navigation";
import type { AuthFormState } from "@/app/login/actions";
import { defaultAuthDeps, resetPassword } from "@/lib/password-auth";

/** The new-password form. On success the token is spent and the user logs in with the new password. */
export async function resetPasswordAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const r = await resetPassword(defaultAuthDeps(), {
    token: String(form.get("token") ?? ""),
    password: String(form.get("password") ?? ""),
  });
  if (r.ok) redirect("/login?reset=1");
  if (r.error === "invalid_input") return { fieldErrors: r.fieldErrors };
  return { error: "This link has expired or was already used. Ask for a new one from the log-in page." };
}
