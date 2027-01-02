"use client";

/**
 * The waitlist table: masked email, role, platforms, joined, invited, unsubscribed, and Invite on
 * each row (the instant, one-person flow). Tick rows and "Invite selected" makes a Beta-invite
 * campaign for them instead, which the worker sends under the daily cap; you land on its page.
 * Only masked addresses reach the browser.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { ConfirmSend } from "@/components/admin/confirm-send";
import { Alert, Button, cx } from "@/components/ui";
import { countSelectedAction, inviteSelectedAction } from "./actions";
import { InviteButton } from "./controls";

export interface WaitlistTableRow {
  id: string;
  maskedEmail: string;
  role: string;
  platforms: string;
  joined: string;
  invited: string | null;
  unsubscribed: string | null;
}

const td = "px-3 py-2.5 align-middle";

export function WaitlistTable({ rows }: { rows: WaitlistTableRow[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const selectable = rows.filter((r) => !r.unsubscribed);
  const allOn = selectable.length > 0 && selectable.every((r) => picked.has(r.id));

  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const ask = () =>
    start(async () => {
      setError(null);
      const r = await countSelectedAction([...picked]);
      if (r.error || r.count === undefined) setError(r.error ?? "Check the selection.");
      else if (r.count === 0) setError("None of the selected people can be invited right now.");
      else setCount(r.count);
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted" aria-live="polite">
          {picked.size ? `${picked.size} selected` : "Tick people to invite several at once."}
        </p>
        <Button type="button" disabled={!picked.size || pending} onClick={ask}>
          <Send size={16} aria-hidden />
          {pending ? "Checking…" : `Invite selected${picked.size ? ` (${picked.size})` : ""}`}
        </Button>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="relative overflow-x-auto border border-divider">
        <table className="w-full min-w-[860px] border-collapse text-left text-sm">
          <caption className="sr-only">Waitlist entries, newest first</caption>
          <thead className="border-b border-divider text-[13px] text-muted">
            <tr>
              <th scope="col" className="w-12 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Select everyone who can be invited"
                  className="size-5 cursor-pointer accent-[var(--color-accent)]"
                  checked={allOn}
                  onChange={(e) => setPicked(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())}
                />
              </th>
              {["Email", "Role", "Platforms", "Joined", "Invited", "Unsubscribed"].map((h) => (
                <th key={h} scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap">
                  {h}
                </th>
              ))}
              <th scope="col" className="px-3 py-2.5">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cx("border-b border-hairline last:border-b-0", picked.has(r.id) && "bg-accent/6")}>
                <td className={td}>
                  {r.unsubscribed ? null : (
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.maskedEmail}`}
                      className="size-5 cursor-pointer accent-[var(--color-accent)]"
                      checked={picked.has(r.id)}
                      onChange={(e) => toggle(r.id, e.target.checked)}
                    />
                  )}
                </td>
                <td className={cx(td, "font-mono text-[13px]")}>{r.maskedEmail}</td>
                <td className={cx(td, "text-muted")}>{r.role}</td>
                <td className={cx(td, "text-muted")}>{r.platforms}</td>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{r.joined}</td>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{r.invited ?? <span className="text-muted">No</span>}</td>
                <td className={cx(td, "whitespace-nowrap tabular-nums")}>{r.unsubscribed ?? <span className="text-muted">No</span>}</td>
                <td className={td}>{r.unsubscribed ? null : <InviteButton id={r.id} label={r.invited ? "Resend invite" : "Invite"} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmSend
        open={count !== null}
        onClose={() => setCount(null)}
        count={count ?? 0}
        confirmLabel="Invite"
        rows={[
          { label: "Audience", value: "Selected waitlist members" },
          { label: "Template", value: "Beta invite, a single-use link each" },
          { label: "Subject", value: "Your Vywal invite is ready" },
        ]}
        onConfirm={async () => {
          const r = await inviteSelectedAction([...picked], count);
          if (r.error) {
            if (r.count !== undefined) setCount(r.count);
            return r.error;
          }
          router.push(`/admin/emails/${r.id}`);
        }}
      />
    </div>
  );
}
