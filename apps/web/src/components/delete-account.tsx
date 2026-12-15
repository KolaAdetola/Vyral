"use client";

/**
 * "Delete account" with a confirmation, in the style of the design's delete and disconnect dialogs.
 * The user types their email to confirm; the server checks it again.
 */
import { useId, useState, useTransition } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Button, Input, Label } from "@/components/ui";

export function DeleteAccountButton({
  email,
  action,
}: {
  email: string;
  /** The page's server action. Redirects on success; returns an error message otherwise. */
  action: (formData: FormData) => Promise<{ error: string } | void>;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const inputId = useId();
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  const close = () => {
    if (pending) return;
    setOpen(false);
    setTyped("");
    setError(null);
  };

  return (
    <>
      <Button type="button" variant="danger" onClick={() => setOpen(true)} className="self-start">
        Delete account
      </Button>
      <Dialog open={open} onClose={close} title="Delete your account?" showClose={false}>
        <p className="text-sm">
          This permanently deletes your account and everything listed on this page. Posts already on YouTube or TikTok
          stay live. This can&apos;t be undone.
        </p>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!matches) return;
            setError(null);
            start(async () => {
              const fd = new FormData();
              fd.set("confirmEmail", typed);
              const result = await action(fd);
              if (result?.error) setError(result.error);
            });
          }}
        >
          <div className="flex flex-col gap-[5px]">
            <Label htmlFor={inputId}>
              Type <span className="font-semibold">{email}</span> to confirm
            </Label>
            <Input
              id={inputId}
              type="email"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={pending}
            />
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close} disabled={pending}>
              Keep my account
            </Button>
            <Button type="submit" variant="danger" disabled={!matches || pending}>
              {pending ? "Deleting…" : "Delete account"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
