"use client";

/**
 * The product updates opt-in (User.productUpdates). Off by default; saved as soon as it changes.
 * If the save fails, the box goes back to what's stored and says so.
 */
import { useState, useTransition } from "react";
import { Checkbox } from "@/components/ui";
import { saveProductUpdatesAction } from "./email-updates-action";

export function EmailUpdates({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <Checkbox
        id="product-updates"
        label="Send me product updates"
        hint="Occasional news about Vywal: new platforms and features. Unsubscribe any time from the link in each email."
        checked={on}
        disabled={pending}
        onChange={(next) => {
          setOn(next);
          setError(false);
          start(async () => {
            const r = await saveProductUpdatesAction(next);
            if (!r.ok) {
              setOn(!next);
              setError(true);
            }
          });
        }}
      />
      <p aria-live="polite" className="text-[13px] text-err">
        {error ? "That didn't save. Try again." : ""}
      </p>
    </div>
  );
}
