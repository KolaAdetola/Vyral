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

/** Asks the worker to check the numbers now; the page updates when they arrive. */
export function RefreshStatsButton({ postId }: { postId: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "waiting" | "error">("idle");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (state !== "waiting") return;
    // The worker fetches in the background; look again a few times over the next half minute.
    const ticks = [5_000, 15_000, 30_000].map((ms) => setTimeout(() => router.refresh(), ms));
    const done = setTimeout(() => setState("idle"), 31_000);
    return () => [...ticks, done].forEach(clearTimeout);
  }, [state, router]);
  async function refresh() {
    setState("busy");
    try {
      await postJson(`/api/posts/${postId}/metrics`, {});
      setState("waiting");
    } catch (e) {
      setMessage((e as Error).message);
      setState("error");
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button type="button" variant="secondary" onClick={refresh} disabled={state === "busy" || state === "waiting"}>
        <RefreshCw size={16} aria-hidden className={state === "busy" || state === "waiting" ? "animate-spin" : undefined} />
        {state === "waiting" ? "Checking…" : "Refresh"}
      </Button>
      <span aria-live="polite" className={cx("text-[13px]", state === "error" ? "text-err" : "text-muted")}>
        {state === "waiting" ? "New numbers show up here in a moment." : state === "error" ? message : ""}
      </span>
    </span>
  );
}
