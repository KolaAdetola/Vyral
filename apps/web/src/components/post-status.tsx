"use client";

/** After Publish: polls the post every 3 seconds and shows each target's progress. */
import { useEffect, useState } from "react";
import { Alert, Badge, buttonClass, Card, Spinner } from "@/components/ui";

interface TargetView {
  id: string;
  status: "QUEUED" | "POSTING" | "PUBLISHED" | "FAILED";
  platformStatus: string | null;
  errorType: string | null;
  errorMessage: string | null;
  externalPostUrl: string | null;
  attempts: number;
  socialAccount: { platform: string; displayName: string };
}

const POLL_MS = 3_000;

function describe(t: TargetView): { label: string; tone: "neutral" | "accent" | "success" | "danger" } {
  if (t.status === "PUBLISHED") return { label: "Published", tone: "success" };
  if (t.status === "FAILED") return { label: "Failed", tone: "danger" };
  if (t.status === "POSTING") {
    if (t.platformStatus === "UPLOADING") return { label: "Uploading to TikTok", tone: "accent" };
    if (t.platformStatus === "PROCESSING") return { label: "TikTok is processing", tone: "accent" };
    return { label: "Posting", tone: "accent" };
  }
  return { label: t.attempts > 0 ? "Waiting to retry" : "Queued", tone: "neutral" };
}

export function PostStatus({ postId, onNewPost }: { postId: string; onNewPost: () => void }) {
  const [targets, setTargets] = useState<TargetView[] | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/posts/${postId}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { targets: TargetView[] };
          setTargets(data.targets);
          setOffline(false);
          if (data.targets.every((t) => t.status === "PUBLISHED" || t.status === "FAILED")) stop = true;
        }
      } catch {
        setOffline(true); // keep trying: slow or dropped connections are normal on mobile
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [postId]);

  const done = targets?.every((t) => t.status === "PUBLISHED" || t.status === "FAILED");

  return (
    <Card>
      <h2 className="text-lg font-semibold">Publishing</h2>
      <div className="mt-3 flex flex-col gap-3" aria-live="polite">
        {!targets ? <Spinner label="Sending to the queue" /> : null}
        {targets?.map((t) => {
          const d = describe(t);
          return (
            <div key={t.id} className="flex flex-col gap-2 rounded-lg bg-surface-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{t.socialAccount.displayName}</span>
                <Badge tone={d.tone}>{d.label}</Badge>
              </div>
              {t.status === "POSTING" || t.status === "QUEUED" ? <Spinner label="Working on it" /> : null}
              {t.status === "QUEUED" && t.errorMessage ? <p className="text-sm text-muted">{t.errorMessage}</p> : null}
              {t.status === "PUBLISHED" ? (
                <p className="text-sm text-muted">
                  Done. It may take a few minutes to appear on your TikTok profile.
                  {t.externalPostUrl ? (
                    <>
                      {" "}
                      <a href={t.externalPostUrl} target="_blank" rel="noreferrer" className="text-accent underline">
                        Open on TikTok
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              {t.status === "FAILED" ? (
                <>
                  <Alert tone="danger">{t.errorMessage ?? "The post failed."}</Alert>
                  {t.errorType === "AUTH_EXPIRED" ? (
                    <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
                      Reconnect TikTok
                    </a>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
        {offline ? <Alert tone="warning">Connection lost. Still checking…</Alert> : null}
      </div>
      {done ? (
        <button type="button" onClick={onNewPost} className={buttonClass("secondary", "mt-4 w-full")}>
          Create another post
        </button>
      ) : null}
    </Card>
  );
}
