"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff } from "lucide-react";
import { revealEmailAction } from "./actions";

/** The masked email with a Reveal toggle. Revealing asks the server (which logs it); hiding doesn't. */
export function RevealEmail({ userId, masked }: { userId: string; masked: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = email !== null;

  function toggle() {
    if (shown) {
      setEmail(null);
      return;
    }
    setError(null);
    start(async () => {
      const r = await revealEmailAction(userId);
      if (r.email) setEmail(r.email);
      else setError(r.error ?? "Couldn't reveal it. Try again.");
    });
  }

  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 font-mono text-[13px] break-all" aria-live="polite">
        {email ?? masked}
      </span>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={shown}
        aria-label={shown ? `Hide the email for ${masked}` : `Reveal the email for ${masked}`}
        title={shown ? "Hide" : "Reveal (logged)"}
        className="-my-2 inline-flex size-9 shrink-0 items-center justify-center text-muted hover:bg-foreground/6 hover:text-foreground disabled:opacity-60"
      >
        {shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-err">
          {error}
        </span>
      ) : null}
    </span>
  );
}
