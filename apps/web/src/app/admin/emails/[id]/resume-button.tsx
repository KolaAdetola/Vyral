"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui";
import { resumeAction } from "../actions";

/** Carries on a paused or stopped campaign now. The worker still keeps to the daily cap. */
export function ResumeButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await resumeAction(id);
            setMessage({ ok: r.ok, text: r.message });
            if (r.ok) router.refresh();
          })
        }
      >
        <Play size={16} aria-hidden />
        {pending ? "Resuming…" : "Resume now"}
      </Button>
      <p role="status" className={message && !message.ok ? "text-sm text-err" : "text-sm text-muted"}>
        {message?.text}
      </p>
    </div>
  );
}
