"use client";

import { useActionState, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Alert, Button, Input } from "@/components/ui";
import { createInviteCodeAction, inviteEntryAction, type AdminActionState } from "./actions";

/** "Invite" (or "Resend invite") on one waitlist row. */
export function InviteButton({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState(inviteEntryAction, {} as AdminActionState);
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" disabled={pending} className="min-h-11 whitespace-nowrap">
        {pending ? "Sending…" : label}
      </Button>
      {state.message ? (
        <p role={state.ok ? "status" : "alert"} className={state.ok ? "text-[13px] text-ok" : "text-[13px] text-err"}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

/** Make a single-use link that isn't tied to an email. Shown once; copy it now. */
export function CreateInviteCode() {
  const [state, action, pending] = useActionState(createInviteCodeAction, {} as AdminActionState);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <form action={action}>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Creating…" : "Create an invite link"}
        </Button>
      </form>
      {state.link ? (
        <Alert tone="success" title="Link created.">
          It works once and is shown only now. Send it to the person yourself.
          <div className="mt-2 flex w-full gap-2">
            <Input readOnly value={state.link} aria-label="Invite link" className="min-w-0 flex-1 font-mono text-[13px]" onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigator.clipboard?.writeText(state.link!).then(() => setCopied(true))}
              aria-label={copied ? "Copied" : "Copy link"}
            >
              {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            </Button>
          </div>
        </Alert>
      ) : null}
    </div>
  );
}
