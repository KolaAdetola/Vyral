import { CircleCheck, CircleX, Clock, LoaderCircle, PauseCircle } from "lucide-react";
import { cx } from "@/components/ui";
import { STATUS_LABEL } from "./labels";

/** A campaign's status as an icon and words, so colour is never the only signal. */
export function StatusBadge({ status }: { status: string }) {
  const Icon =
    status === "DONE"
      ? CircleCheck
      : status === "FAILED"
        ? CircleX
        : status === "PAUSED_CAP"
          ? PauseCircle
          : status === "SENDING"
            ? LoaderCircle
            : Clock;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 text-sm whitespace-nowrap",
        status === "DONE" ? "text-ok" : status === "FAILED" ? "text-err" : status === "PAUSED_CAP" ? "text-warn" : "text-muted",
      )}
    >
      <Icon size={16} aria-hidden />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
