"use client";

/**
 * Small client pieces for the Posts and Stats screens: Retry for a failed account, Refresh for
 * stats, and a quiet auto-update while anything is still posting.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { postJson } from "@/lib/upload-client";
import { Button, cx } from "@/components/ui";

/** Re-renders the server page every few seconds while `active`, like the design's "Updates automatically". */
export function AutoRefresh({ active, everyMs = 5_000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  return null;
}

export function RetryButton({
  postId,
  targetId,
  variant = "secondary",
  className,
}: {
  postId: string;
  targetId: string;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/posts/${postId}/targets/${targetId}/retry`, {});
      start(() => router.refresh());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" variant={variant} onClick={retry} disabled={busy} className={cx("min-h-10", className)}>
        {busy ? <LoaderCircle size={16} aria-hidden className="animate-spin" /> : <RefreshCw size={16} aria-hidden />}
        {busy ? "Retrying…" : "Retry"}
      </Button>
      {error ? (
        <span role="alert" className="text-[13px] text-err">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Asks the worker to check the numbers now; the page updates when they arrive. `checkedAt` is the
 * post's last check as the page shows it: when it moves past the moment of the tap, the check has
 * landed and "Refreshed" is announced.
 */
export function RefreshStatsButton({ postId, checkedAt }: { postId: string; checkedAt: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "waiting" | "done" | "slow" | "error">("idle");
  const [message, setMessage] = useState("");
  const [tappedAt, setTappedAt] = useState(0);
  const landed = state === "waiting" && checkedAt !== null && new Date(checkedAt).getTime() >= tappedAt;
  const shown = landed ? "done" : state;

  useEffect(() => {
    if (state !== "waiting" || landed) return;
    // The worker fetches in the background; look again a few times over the next half minute.
    const ticks = [5_000, 15_000, 30_000].map((ms) => setTimeout(() => router.refresh(), ms));
    const slow = setTimeout(() => setState("slow"), 31_000);
    return () => [...ticks, slow].forEach(clearTimeout);
  }, [state, landed, router]);

  // "Refreshed" (or "Still checking") fades back to nothing after a few seconds.
  useEffect(() => {
    if (shown !== "done" && shown !== "slow") return;
    const t = setTimeout(() => setState("idle"), 8_000);
    return () => clearTimeout(t);
  }, [shown]);

  async function refresh() {
    setState("busy");
    // A second's slack: the check's time is the worker's clock.
    setTappedAt(Date.now() - 1_000);
    try {
      await postJson(`/api/posts/${postId}/metrics`, {});
      setState("waiting");
    } catch (e) {
      setMessage((e as Error).message);
      setState("error");
    }
  }

  const spinning = shown === "busy" || shown === "waiting";
  const text =
    shown === "waiting"
      ? "Checking. New numbers show up here in a moment."
      : shown === "done"
        ? "Refreshed."
        : shown === "slow"
          ? "Still checking. The numbers will appear when the platform answers."
          : shown === "error"
            ? message
            : "";
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button type="button" variant="secondary" onClick={refresh} disabled={spinning}>
        <RefreshCw size={16} aria-hidden className={spinning ? "animate-spin motion-reduce:animate-none" : undefined} />
        {shown === "waiting" ? "Checking…" : "Refresh"}
      </Button>
      <span role="status" aria-live="polite" className={cx("max-w-[34ch] text-right text-[13px]", shown === "error" ? "text-err" : "text-muted")}>
        {text}
      </span>
    </span>
  );
}
