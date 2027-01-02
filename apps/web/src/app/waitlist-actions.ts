"use server";

/**
 * The landing page's waitlist form (components/waitlist-form.tsx). The shared Zod schema runs in
 * the browser first and again here inside waitlist.ts (CLAUDE.md rule 7). The answer is the same
 * whether or not the email was already on the list; the email is returned only to show it back to
 * the person who typed it.
 */
import { headers } from "next/headers";
import { after } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { defaultWaitlistDeps, joinWaitlist, type WaitlistFieldErrors } from "@/lib/waitlist";

export interface WaitlistFormState {
  status: "idle" | "success" | "error";
  /** On success: the address we'll write to. On error: refills the field. */
  email?: string;
  role?: string;
  platforms?: string[];
  fieldErrors?: WaitlistFieldErrors;
  /** Form-level problem: the bot check, too many tries, or our side. */
  error?: string;
  /** Our side failed, so the button says "Try again" (the design's server state). */
  retry?: boolean;
}

const SERVER_ERROR = "We couldn't add you just now. Your email wasn't saved. Please try again in a minute.";

export async function joinWaitlistAction(_prev: WaitlistFormState, form: FormData): Promise<WaitlistFormState> {
  const input = {
    email: String(form.get("email") ?? ""),
    role: String(form.get("role") ?? ""),
    platforms: form.getAll("platforms").map(String),
  };
  const keep = { email: input.email, role: input.role, platforms: input.platforms };
  const token = String(form.get("cf-turnstile-response") ?? "");
  try {
    const deps = defaultWaitlistDeps((work) =>
      after(() => work().catch((e) => console.error("waitlist email failed", { error: e instanceof Error ? e.name : "unknown" }))),
    );
    const r = await joinWaitlist(deps, input, token, clientIp(await headers()));
    if (r.ok) return { status: "success", email: r.email };
    switch (r.error) {
      case "invalid_input":
        return { status: "error", ...keep, fieldErrors: r.fieldErrors };
      case "bot_check":
        return { status: "error", ...keep, error: "We couldn't confirm you're a person. Wait a moment, then press the button again." };
      case "rate_limited":
        return { status: "error", ...keep, error: "Too many tries from here. Wait an hour, then try again." };
      case "unavailable":
        return { status: "error", ...keep, error: SERVER_ERROR, retry: true };
    }
  } catch (e) {
    console.error("waitlist join failed", { error: e instanceof Error ? e.name : "unknown" });
    return { status: "error", ...keep, error: SERVER_ERROR, retry: true };
  }
}
