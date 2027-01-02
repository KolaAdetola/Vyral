"use client";

/**
 * The last step before a campaign is queued: who it goes to, how many, the subject, and
 * "This cannot be undone." Over 20 recipients, the admin types the count to confirm. Used by
 * Emails > Compose and by Waitlist > Invite selected.
 */
import { useState, useTransition, type ReactNode } from "react";
import { Alert, Button, Input, Label } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";

export const TYPE_TO_CONFIRM_OVER = 20;

export function ConfirmSend({
  open,
  onClose,
  count,
  rows,
  confirmLabel = "Send",
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  count: number;
  rows: { label: string; value: ReactNode }[];
  confirmLabel?: string;
  /** Resolves to an error message, or nothing when it worked (the caller navigates away). */
  onConfirm: () => Promise<string | void>;
}) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const needsTyping = count > TYPE_TO_CONFIRM_OVER;
  const ready = !needsTyping || typed.trim() === String(count);

  const close = () => {
    if (pending) return;
    setTyped("");
    setError(null);
    onClose();
  };

  return (
    <Dialog open={open} onClose={close} title="Send this email?">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted">{r.label}</dt>
            <dd className="min-w-0 break-words">{r.value}</dd>
          </div>
        ))}
        <dt className="text-muted">Recipients</dt>
        <dd className="font-semibold tabular-nums">{count.toLocaleString("en-GB")}</dd>
      </dl>
      <p className="text-sm text-pretty">
        The worker sends them a few a second, up to the daily cap, and carries on the next day if it&apos;s reached.{" "}
        <strong>This cannot be undone.</strong>
      </p>
      {needsTyping ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm-count">Type {count} to confirm</Label>
          <Input id="confirm-count" inputMode="numeric" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={close} disabled={pending}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!ready || pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const e = await onConfirm();
              if (e) setError(e);
            })
          }
        >
          {pending ? "Queueing…" : `${confirmLabel} to ${count.toLocaleString("en-GB")}`}
        </Button>
      </div>
    </Dialog>
  );
}
