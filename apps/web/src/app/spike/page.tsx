"use client";

/**
 * Publish spike page (PHASES.md step 1). Deliberately bare: it proves upload -> queue -> YouTube.
 * The real upload UI (resumable multipart) and composer come in step 4.
 */
import { useEffect, useState } from "react";
import { VIDEO_LIMITS, videoMetaSchema } from "@vywal/shared";
import { postJson, putPart, readDuration } from "@/lib/upload-client";

type Phase = "idle" | "uploading" | "publishing" | "queued" | "error";

interface TargetStatus {
  status: "QUEUED" | "POSTING" | "PUBLISHED" | "FAILED";
  attempts: number;
  errorMessage: string | null;
  externalPostUrl: string | null;
}

export default function SpikePage() {
  const [workspaceId, setWorkspaceId] = useState("seed_ws_a");
  const [socialAccountId, setSocialAccountId] = useState("");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [madeForKids, setMadeForKids] = useState<boolean | null>(null); // no default (YouTube rule)
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [postTargetId, setPostTargetId] = useState("");
  const [target, setTarget] = useState<TargetStatus | null>(null);

  useEffect(() => {
    if (!postTargetId) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/spike/status?workspaceId=${encodeURIComponent(workspaceId)}&postTargetId=${postTargetId}`);
      if (!res.ok) return;
      const next = (await res.json()) as TargetStatus;
      setTarget(next);
      if (next.status === "PUBLISHED" || next.status === "FAILED") clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [postTargetId, workspaceId]);

  async function publish() {
    setError("");
    setTarget(null);
    setPostTargetId("");
    try {
      if (!file) throw new Error("Pick a video first");
      const durationSec = await readDuration(file);
      const meta = videoMetaSchema.safeParse({ mimeType: file.type, sizeBytes: file.size, durationSec });
      if (!meta.success) throw new Error(meta.error.issues[0]?.message ?? "This video can't be used");

      setPhase("uploading");
      setProgress(0);
      const { videoId, uploadId, partUrl } = await postJson<{
        videoId: string;
        uploadId: string;
        partUrl: string;
      }>("/api/spike/uploads", { workspaceId, fileName: file.name, ...meta.data });
      const etag = await putPart(partUrl, file, setProgress);

      setPhase("publishing");
      const result = await postJson<{ postTargetId: string }>("/api/spike/publish", {
        workspaceId,
        videoId,
        socialAccountId,
        uploadId,
        etag,
        title,
        caption,
        madeForKids,
      });
      setPostTargetId(result.postTargetId);
      setPhase("queued");
    } catch (e) {
      setError((e as Error).message);
      setPhase("error");
    }
  }

  const busy = phase === "uploading" || phase === "publishing";
  const maxMb = Math.round(VIDEO_LIMITS.maxSizeBytes / (1024 * 1024));

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 p-6">
      <h1 className="font-heading text-3xl font-semibold">Vywal publish spike</h1>
      <p className="text-sm text-muted">
        Uploads one video to storage and publishes it to YouTube as a private video. MP4 or MOV, up
        to {VIDEO_LIMITS.maxDurationSec}s and {maxMb} MB.
      </p>
      <p className="text-sm text-muted">
        In mock mode, put a tag in the caption to try an error path: <code>[fail:auth]</code>,{" "}
        <code>[fail:media]</code>, <code>[fail:rate]</code>, <code>[fail:down]</code> (add{" "}
        <code>:N</code> to fail N times) or <code>[slow]</code>.
      </p>

      <label className="flex flex-col gap-1 text-sm">
        Workspace ID
        <input className="min-h-11 border border-divider bg-field px-3 py-2" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        YouTube socialAccountId (printed by db:seed or connect:youtube)
        <input className="min-h-11 border border-divider bg-field px-3 py-2" value={socialAccountId} onChange={(e) => setSocialAccountId(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Title
        <input className="min-h-11 border border-divider bg-field px-3 py-2" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Caption
        <textarea className="min-h-11 border border-divider bg-field px-3 py-2" maxLength={5000} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </label>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend>Is this video made for kids? (required by YouTube)</legend>
        {(
          [
            [true, "Yes, it's made for kids"],
            [false, "No, it's not made for kids"],
          ] as const
        ).map(([value, label]) => (
          <label key={label} className="flex min-h-11 items-center gap-2">
            <input type="radio" name="made-for-kids" checked={madeForKids === value} onChange={() => setMadeForKids(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        Video
        <input type="file" accept="video/mp4,video/quicktime" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>

      <button
        className="min-h-11 border border-accent bg-accent px-4 py-2 font-heading font-semibold text-background disabled:opacity-50"
        disabled={busy || !file || !title.trim() || !socialAccountId || madeForKids === null}
        onClick={publish}
      >
        {phase === "uploading" ? `Uploading ${progress}%` : phase === "publishing" ? "Queueing…" : "Upload and publish"}
      </button>

      {phase === "uploading" && (
        <progress className="w-full" max={100} value={progress} aria-label="Upload progress" />
      )}
      {error && <p role="alert" className="text-sm text-err">{error}</p>}
      {postTargetId && (
        <p className="text-sm" aria-live="polite">
          Target <code>{postTargetId}</code>: {target?.status ?? "QUEUED"}
          {target?.attempts ? ` (attempt ${target.attempts})` : ""}
          {target?.errorMessage ? `: ${target.errorMessage}` : ""}
          {target?.externalPostUrl && (
            <>
              {" "}
              <a className="underline" href={target.externalPostUrl} target="_blank" rel="noreferrer">
                Open on YouTube
              </a>
            </>
          )}
        </p>
      )}
    </main>
  );
}
