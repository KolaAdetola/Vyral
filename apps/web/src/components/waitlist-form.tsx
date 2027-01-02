"use client";

/**
 * design/source/landing.dc.html, the "join" form: email, the optional role and platforms the brief
 * adds, the consent line, a Cloudflare Turnstile check, then the "You're on the list" card.
 *
 * - The shared Zod schema runs here first and again in the server action (CLAUDE.md rule 7).
 * - Every field has a visible label; errors sit under their field, tied with aria-describedby, and
 *   focus moves to the first problem. On success, focus moves to the confirmation.
 * - While sending, the whole form is disabled and the button says "Joining…".
 * - Turnstile runs invisibly unless Cloudflare wants an interaction. Without a site key (local
 *   development) the widget is left out and the server skips the check (lib/turnstile.ts).
 */
import Link from "next/link";
import Script from "next/script";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { WAITLIST_PLATFORMS, WAITLIST_ROLES, waitlistJoinSchema, type WaitlistPlatform, type WaitlistRoleInput } from "@vywal/shared";
import { joinWaitlistAction, type WaitlistFormState } from "@/app/waitlist-actions";
import { buttonClass, Corners, cx, Input, Select } from "@/components/ui";

export const WAITLIST_EMAIL_ID = "waitlist-email";

const ROLE_LABEL: Record<WaitlistRoleInput, string> = {
  creator: "Creator",
  manager: "Social media manager",
  agency: "Agency",
  other: "Something else",
};
const PLATFORM_LABEL: Record<WaitlistPlatform, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  other: "Other",
};

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Cloudflare's widget, rendered explicitly so React owns when it appears and resets. */
function Turnstile({ siteKey, resetKey }: { siteKey: string; resetKey: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, {
      sitekey: siteKey,
      action: "waitlist",
      appearance: "interaction-only",
      // Match the page: the theme script has set data-theme on <html> by now.
      theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
      size: "flexible",
    });
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [ready, siteKey]);

  // A token works once: get a fresh one after every answer from the server.
  useEffect(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, [resetKey]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <div ref={box} className="empty:hidden" />
    </>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <p id={id} aria-live="polite" className={cx("flex items-start gap-1.5 text-sm text-err", !message && "hidden")}>
      <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function WaitlistForm({ siteKey }: { siteKey?: string }) {
  const [state, formAction, pending] = useActionState(joinWaitlistAction, { status: "idle" } as WaitlistFormState);
  const [clientErrors, setClientErrors] = useState<WaitlistFormState["fieldErrors"]>();
  // React resets the form after each action, and a <select> goes back to its first default.
  // Effects run after that reset, so put the person's answer back here.
  const roleRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (state.status === "error" && roleRef.current) roleRef.current.value = state.role ?? "";
  }, [state]);
  const emailRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  const errors = clientErrors ?? state.fieldErrors ?? {};
  const emailError = errors.email;
  const otherError = errors.role ?? errors.platforms;

  useEffect(() => {
    if (state.status === "success") doneRef.current?.focus();
    else if (state.status === "error" && state.fieldErrors?.email) emailRef.current?.focus();
  }, [state]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const data = new FormData(e.currentTarget);
    const parsed = waitlistJoinSchema.safeParse({
      email: String(data.get("email") ?? ""),
      role: String(data.get("role") ?? ""),
      platforms: data.getAll("platforms").map(String),
    });
    if (parsed.success) {
      setClientErrors(undefined);
      return;
    }
    e.preventDefault();
    const found: NonNullable<WaitlistFormState["fieldErrors"]> = {};
    for (const i of parsed.error.issues) {
      const k = i.path[0] as keyof typeof found;
      if (k && !found[k]) found[k] = i.message;
    }
    setClientErrors(found);
    if (found.email) emailRef.current?.focus();
  }

  if (state.status === "success") {
    return (
      <div role="status" className="blueprint flex items-start gap-3 bg-background p-[18px]">
        <Corners />
        <CircleCheck size={24} aria-hidden className="shrink-0 text-ok" />
        <div className="flex flex-col gap-1">
          <h3 ref={doneRef} tabIndex={-1} className="text-[22px] outline-none">
            You&apos;re on the list.
          </h3>
          <p className="text-[15px] text-pretty">
            We&apos;ll email <strong className="font-semibold break-all">{state.email}</strong> when your invite is ready. You can
            unsubscribe at any time.
          </p>
        </div>
      </div>
    );
  }

  const chosen = new Set(state.platforms ?? []);
  return (
    <form action={formAction} onSubmit={onSubmit} onInput={() => clientErrors && setClientErrors(undefined)} noValidate aria-labelledby="join-h">
      <fieldset disabled={pending} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={WAITLIST_EMAIL_ID} className="text-sm font-medium">
            Email address
          </label>
          <Input
            ref={emailRef}
            id={WAITLIST_EMAIL_ID}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            defaultValue={state.email}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={cx(emailError && "waitlist-email-error", "waitlist-consent") || undefined}
            className={cx("min-h-12 bg-background text-base", emailError && "border-err")}
          />
          <FieldError id="waitlist-email-error" message={emailError} />
          <p id="waitlist-consent" className="text-sm text-pretty text-muted">
            We&apos;ll email you about your early access. You can unsubscribe at any time. Read our{" "}
            <Link href="/privacy" className="text-accent-700 underline-offset-3 hover:text-accent hover:underline">
              Privacy policy
            </Link>
            .
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <div className="flex flex-col gap-2">
            <label htmlFor="waitlist-role" className="text-sm font-medium">
              What describes you best? <span className="font-normal text-muted">Optional</span>
            </label>
            <Select ref={roleRef} id="waitlist-role" name="role" defaultValue="" className="min-h-12 bg-background">
              <option value="">Choose one</option>
              {WAITLIST_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </div>
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Where do you post? <span className="font-normal text-muted">Optional</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {WAITLIST_PLATFORMS.map((p) => (
                <label
                  key={p}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 border border-divider bg-background px-3 text-[15px] transition-colors duration-150 hover:border-foreground/40 has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                >
                  <input
                    type="checkbox"
                    name="platforms"
                    value={p}
                    defaultChecked={chosen.has(p)}
                    className="size-4 cursor-[inherit] accent-accent focus-visible:outline-none"
                  />
                  {PLATFORM_LABEL[p]}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <FieldError id="waitlist-other-error" message={otherError} />

        {siteKey ? <Turnstile siteKey={siteKey} resetKey={state} /> : null}

        <div className="flex flex-col gap-3">
          <button type="submit" className={buttonClass("primary", "min-h-12 self-start px-[22px] text-[17px] disabled:cursor-wait")}>
            <Corners />
            {pending ? <LoaderCircle size={18} aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
            {pending ? "Joining…" : state.retry ? "Try again" : "Join the waitlist"}
          </button>
          <p role="status" className="sr-only">
            {pending ? "Adding you to the list…" : ""}
          </p>
          {state.error ? (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-err">
              <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
              <span>{state.error}</span>
            </p>
          ) : null}
        </div>
      </fieldset>
    </form>
  );
}
