"use client";

/**
 * Publish spike page (PHASES.md step 1). Deliberately bare: it proves upload -> queue -> YouTube.
 * The real upload UI (resumable multipart) and composer come in step 4.
 */
import { useEffect, useState } from "react";
import { VIDEO_LIMITS, videoMetaSchema } from "@vywal/shared";

type Phase = "idle" | "uploading" | "publishing" | "queued" | "error";

interface TargetStatus {
  status: "QUEUED" | "POSTING" | "PUBLISHED" | "FAILED";
  attempts: number;
  errorMessage: string | null;
  externalPostUrl: string | null;
}

function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("video");
    const url = URL.createObjectURL(file);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(el.duration);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read this video. Use an MP4 or MOV file."));
    };
    el.src = url;
  });
}

function putToR2(url: string, file: File, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (HTTP ${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(file);
  });
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (HTTP ${res.status})`);
  return data as T;
}

export default function SpikePage() {
  const [workspaceId, setWorkspaceId] = useState("seed_ws_a");
  const [socialAccountId, setSocialAccountId] = useState("");
  const [title, setTitle] = useState("");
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
      const { videoId, uploadUrl } = await postJson<{ videoId: string; uploadUrl: string }>(
        "/api/spike/uploads",
        { workspaceId, fileName: file.name, ...meta.data },
      );
      await putToR2(uploadUrl, file, setProgress);

      setPhase("publishing");
      const result = await postJson<{ postTargetId: string }>("/api/spike/publish", {
        workspaceId,
        videoId,
        socialAccountId,
        title,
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
      <h1 className="text-2xl font-semibold">Vywal publish spike</h1>
      <p className="text-sm text-zinc-500">
        Uploads one video to R2 and publishes it to YouTube as a private video. MP4 or MOV, up to{" "}
        {VIDEO_LIMITS.maxDurationSec}s and {maxMb} MB.
      </p>

      <label className="flex flex-col gap-1 text-sm">
        Workspace ID
        <input className="rounded border px-3 py-2" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        YouTube socialAccountId (printed by connect:youtube)
        <input className="rounded border px-3 py-2" value={socialAccountId} onChange={(e) => setSocialAccountId(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Title
        <input className="rounded border px-3 py-2" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Video
        <input type="file" accept="video/mp4,video/quicktime" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>

      <button
        className="rounded bg-[#82a8cd] px-4 py-2 font-medium text-[#131517] disabled:opacity-50"
        disabled={busy || !file || !title.trim() || !socialAccountId}
        onClick={publish}
      >
        {phase === "uploading" ? `Uploading ${progress}%` : phase === "publishing" ? "Queueing…" : "Upload and publish"}
      </button>

      {phase === "uploading" && (
        <progress className="w-full" max={100} value={progress} aria-label="Upload progress" />
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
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
