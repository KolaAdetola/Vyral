"use client";

/**
 * The email forms on /login (log in, create account, forgot password) and /reset-password.
 * Every field has a visible label, inline errors tied to it with aria-describedby, and the right
 * autocomplete. The shared Zod schemas run in the browser first (CLAUDE.md rule 7) and again in the
 * server action. Enter submits; the submit button shows progress and can't be pressed twice.
 */
import Link from "next/link";
import { useActionState, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, Mail } from "lucide-react";
import type { ZodType } from "zod";
import { forgotPasswordSchema, logInSchema, PASSWORD_MIN, resetPasswordSchema, signUpSchema } from "@vywal/shared";
import type { AuthFormState } from "@/app/login/actions";
import { Alert, Button, Corners, cx, Input, Spinner } from "@/components/ui";
import { InviteOnlyNotice } from "@/components/invite-only-notice";

type Action = (prev: AuthFormState, form: FormData) => Promise<AuthFormState>;
type Errors = Partial<Record<string, string>>;

// ── Fields ─────────────────────────────────────────────────────────────────

function describedBy(...ids: (string | false | undefined)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}

function FieldMessage({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  return (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      <p id={`${id}-error`} aria-live="polite" className={cx("text-[13px] text-err", !error && "hidden")}>
        {error}
      </p>
    </>
  );
}

function TextField({
  name,
  label,
  error,
  hint,
  ...input
}: {
  name: string;
  label: string;
  error?: string;
  hint?: ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name">) {
  const id = useId();
  return (
    <div className="flex flex-col gap-[5px]">
      <label htmlFor={id} className="text-xs text-foreground/70">
        {label}
      </label>
      <Input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined)}
        className={cx(error && "border-err")}
        {...input}
      />
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

function PasswordField({
  name = "password",
  label = "Password",
  autoComplete,
  error,
  hint,
  labelAction,
  placeholder,
}: {
  name?: string;
  label?: string;
  autoComplete: "current-password" | "new-password";
  placeholder?: string;
  error?: string;
  hint?: ReactNode;
  labelAction?: ReactNode;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex flex-col gap-[5px]">
      <div className="flex items-end justify-between gap-3">
        <label htmlFor={id} className="text-xs text-foreground/70">
          {label}
        </label>
        {labelAction}
      </div>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          placeholder={placeholder}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={128}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined)}
          className={cx("pr-12", error && "border-err")}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={id}
          aria-pressed={visible}
          className="absolute top-0 right-0 inline-flex size-11 cursor-pointer items-center justify-center text-muted hover:text-foreground"
        >
          {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

function SubmitButton({ pending, children, pendingLabel }: { pending: boolean; children: ReactNode; pendingLabel: string }) {
  return (
    <Button type="submit" className="w-full" disabled={pending} aria-disabled={pending}>
      {pending ? (
        <>
          <Spinner label={pendingLabel} size={16} />
          <span aria-hidden>{pendingLabel}</span>
        </>
      ) : (
        children
      )}
    </Button>
  );
}

// ── Shared form logic ──────────────────────────────────────────────────────

/**
 * Browser-side check before the action runs: block the submit, show every problem inline and focus
 * the first one. Server field errors show until the user edits that field.
 */
function useValidatedForm(schema: ZodType, state: AuthFormState) {
  const [clientErrors, setClientErrors] = useState<Errors>({});
  const [edited, setEdited] = useState<Set<string>>(() => new Set());

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const result = schema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    setEdited(new Set());
    if (result.success) {
      setClientErrors({});
      return;
    }
    e.preventDefault();
    const errors: Errors = {};
    for (const issue of result.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !errors[k]) errors[k] = issue.message;
    }
    setClientErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) e.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  function onInput(e: FormEvent<HTMLFormElement>) {
    const name = (e.target as HTMLInputElement).name;
    if (!name || (!clientErrors[name] && !state.fieldErrors?.[name as keyof typeof state.fieldErrors])) return;
    setEdited((s) => new Set(s).add(name));
    setClientErrors((errors) => {
      const rest = { ...errors };
      delete rest[name];
      return rest;
    });
  }

  const error = (name: string) =>
    clientErrors[name] ?? (edited.has(name) ? undefined : state.fieldErrors?.[name as keyof typeof state.fieldErrors]);

  return { onSubmit, onInput, error };
}

function FormError({ message }: { message?: string }) {
  return message ? <Alert tone="danger">{message}</Alert> : null;
}

// ── Log in ─────────────────────────────────────────────────────────────────

export function LogInForm({ action, next }: { action: Action; next: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useValidatedForm(logInSchema, state);
  return (
    <form action={formAction} onSubmit={form.onSubmit} onInput={form.onInput} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <FormError message={state.error} />
      <TextField
        name="email"
        label="Email"
        placeholder="you@example.com"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        defaultValue={state.email}
        error={form.error("email")}
      />
      <PasswordField
        autoComplete="current-password"
        placeholder="Your password"
        error={form.error("password")}
        labelAction={
          <Link href="/login?mode=forgot" className="-my-3 inline-flex min-h-11 items-center text-[13px] text-accent-700 hover:text-accent">
            Forgot password?
          </Link>
        }
      />
      <SubmitButton pending={pending} pendingLabel="Logging in…">
        Log in
      </SubmitButton>
    </form>
  );
}

// ── Check your email (after sign up and forgot password) ───────────────────

function MailMark() {
  return (
    <span className="blueprint inline-flex size-14 items-center justify-center text-accent-700">
      <Corners />
      <Mail size={26} aria-hidden />
    </span>
  );
}

const RESEND_WAIT_S = 45;

function ResendVerification({ email, action }: { email: string; action: Action }) {
  const [left, setLeft] = useState(RESEND_WAIT_S);
  const [state, resend, pending] = useActionState(async (prev: AuthFormState, form: FormData) => {
    const r = await action(prev, form);
    setLeft(RESEND_WAIT_S);
    return r;
  }, {});
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const waiting = left > 0;
  return (
    <form action={resend} className="flex flex-col gap-2">
      <input type="hidden" name="email" value={email} />
      <Button type="submit" variant="secondary" className="w-full" disabled={waiting || pending}>
        {pending ? "Sending…" : waiting ? `Resend email in 0:${String(left).padStart(2, "0")}` : "Resend email"}
      </Button>
      <p aria-live="polite" className={cx("text-[13px]", state.error ? "text-err" : "text-muted")}>
        {state.error ?? state.notice ?? ""}
      </p>
    </form>
  );
}

export function SignUpForm({
  action,
  resendAction,
  next,
  intro,
  google,
  invite,
}: {
  action: Action;
  resendAction: Action;
  next: string;
  /** The code from an invite link, sent with the form so the new account can use it. */
  invite?: string;
  /** Heading + subline, the Google button and the divider: shown with the form, hidden once sent. */
  intro: ReactNode;
  google: ReactNode;
}) {
  const [editing, setEditing] = useState(true);
  const [state, formAction, pending] = useActionState(async (prev: AuthFormState, form: FormData) => {
    const r = await action(prev, form);
    if (r.sentTo) setEditing(false);
    return r;
  }, {});
  const form = useValidatedForm(signUpSchema, state);

  if (state.sentTo && !editing) {
    return (
      <div className="flex flex-col gap-[18px]">
        <MailMark />
        <div>
          <h1 className="mb-1.5 text-[34px]">Check your email</h1>
          <p className="text-muted">
            We sent a link to <strong className="font-semibold text-foreground">{state.sentTo}</strong>. Open it to verify your
            account. It can take a minute to arrive.
          </p>
        </div>
        <ResendVerification email={state.sentTo} action={resendAction} />
        <p className="text-sm text-muted">
          Not there? Check spam or promotions. Wrong email?{" "}
          <button type="button" onClick={() => setEditing(true)} className="cursor-pointer text-accent-700 underline-offset-3 hover:text-accent hover:underline">
            Change it
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px]">
      {intro}
      {google}
      <form action={formAction} onSubmit={form.onSubmit} onInput={form.onInput} noValidate className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        {invite ? <input type="hidden" name="invite" value={invite} /> : null}
        {state.inviteOnly ? <InviteOnlyNotice /> : <FormError message={state.error} />}
        <TextField name="name" label="Full name" placeholder="e.g. Ada Okafor" autoComplete="name" defaultValue={state.name} error={form.error("name")} />
        <TextField
          name="email"
          label="Email"
          placeholder="you@example.com"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.email ?? state.sentTo}
          error={form.error("email")}
        />
        <PasswordField
          autoComplete="new-password"
          placeholder="Choose a password"
          error={form.error("password")}
          hint={`At least ${PASSWORD_MIN} characters. A short phrase is easy to remember and hard to guess.`}
        />
        <SubmitButton pending={pending} pendingLabel="Creating account…">
          Create account
        </SubmitButton>
      </form>
    </div>
  );
}

// ── Forgot password ────────────────────────────────────────────────────────

export function ForgotPasswordForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useValidatedForm(forgotPasswordSchema, state);

  if (state.sentTo) {
    return (
      <div className="flex flex-col gap-[18px]">
        <MailMark />
        <div>
          <h1 className="mb-1.5 text-[34px]">Check your email</h1>
          <p className="text-muted">
            If <strong className="font-semibold text-foreground">{state.sentTo}</strong> has a Vywal account, we&apos;ve sent it a
            link to choose a new password. The link expires in 1 hour.
          </p>
        </div>
        <p className="text-sm text-muted">
          Not there? Check spam or promotions, or{" "}
          <Link href="/login?mode=forgot" className="text-accent-700 hover:text-accent">
            try another email
          </Link>
          .
        </p>
        <Link href="/login" className="inline-flex min-h-11 items-center self-start text-sm text-accent-700 hover:text-accent">
          Back to log in
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div>
        <h1 className="mb-1 text-[34px]">Reset your password</h1>
        <p className="text-muted">Enter the email you use for Vywal and we&apos;ll send you a link to choose a new password.</p>
      </div>
      <form action={formAction} onSubmit={form.onSubmit} onInput={form.onInput} noValidate className="flex flex-col gap-4">
        <FormError message={state.error} />
        <TextField
          name="email"
          label="Email"
          placeholder="you@example.com"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.email}
          error={form.error("email")}
        />
        <SubmitButton pending={pending} pendingLabel="Sending link…">
          Send reset link
        </SubmitButton>
      </form>
      <Link href="/login" className="inline-flex min-h-11 items-center self-start text-sm text-accent-700 hover:text-accent">
        Back to log in
      </Link>
    </div>
  );
}

// ── Reset password (from the emailed link) ─────────────────────────────────

export function ResetPasswordForm({ action, token }: { action: Action; token: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useValidatedForm(resetPasswordSchema, state);
  return (
    <form action={formAction} onSubmit={form.onSubmit} onInput={form.onInput} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormError message={state.error} />
      <PasswordField
        label="New password"
        autoComplete="new-password"
        placeholder="Choose a new password"
        error={form.error("password")}
        hint={`At least ${PASSWORD_MIN} characters. A short phrase is easy to remember and hard to guess.`}
      />
      <SubmitButton pending={pending} pendingLabel="Saving…">
        Save new password
      </SubmitButton>
    </form>
  );
}
