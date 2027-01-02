"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { refreshStatsAction } from "./actions";

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await refreshStatsAction();
          router.refresh();
        })
      }
    >
      <RefreshCw size={16} aria-hidden className={cx(pending && "motion-safe:animate-spin")} />
      {pending ? "Refreshing…" : "Refresh"}
    </Button>
  );
}
