"use client";

/**
 * Pick a video, check it in the browser (shared Zod schema), upload it straight to storage, then
 * ask the server to complete and re-validate it. Reusable: the composer uses it, and so can any
 * other page that needs a READY video.
 */
import { useId, useState } from "react";
import { VIDEO_LIMITS, videoMetaSchema } from "@vywal/shared";
import { postJson, putPart, readDuration } from "@/lib/upload-client";
import { Alert, cx } from "@/components/ui";

export interface UploadedVideo {
  id: string;
  name: string;
  durationSec: number;
  mimeType: string;
}

type Phase = { kind: "idle" } | { kind: "checking" } | { kind: "uploading"; pct: number } | { kind: "finishing" } | { kind: "error"; message: string };

export function VideoUpload({ onUploaded, disabled }: { onUploaded: (video: UploadedVideo) => void; disabled?: boolean }) {
  const inputId = useId();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const busy = phase.kind === "checking" || phase.kind === "uploading" || phase.kind === "finishing";
  const maxMb = Math.round(VIDEO_LIMITS.maxSizeBytes / (1024 * 1024));

  async function upload(file: File) {
    try {
      setPhase({ kind: "checking" });
      const durationSec = await readDuration(file);
      const meta = videoMetaSchema.safeParse({ mimeType: file.type, sizeBytes: file.size, durationSec });
      if (!meta.success) throw new Error(meta.error.issues[0]?.message ?? "This video can't be used.");

      const { videoId, uploadId, partUrl } = await postJson<{ videoId: string; uploadId: string; partUrl: string }>("/api/videos", {
        fileName: file.name,
        ...meta.data,
      });
      setPhase({ kind: "uploading", pct: 0 });
      const etag = await putPart(partUrl, file, (pct) => setPhase({ kind: "uploading", pct }));
      setPhase({ kind: "finishing" });
      await postJson(`/api/videos/${videoId}/complete`, { uploadId, parts: [{ partNumber: 1, etag }] });
      setPhase({ kind: "idle" });
      onUploaded({ id: videoId, name: file.name, durationSec: meta.data.durationSec, mimeType: meta.data.mimeType });
    } catch (e) {
      setPhase({ kind: "error", message: (e as Error).message });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={inputId}
        className={cx(
          "flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border p-4 text-center",
          busy || disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer hover:border-accent",
        )}
      >
        <span className="font-semibold text-accent">{busy ? "Uploading…" : "Choose a video to upload"}</span>
        <span className="text-xs text-muted">
          MP4 or MOV, up to {VIDEO_LIMITS.maxDurationSec} seconds and {maxMb} MB
        </span>
      </label>
      <input
        id={inputId}
        type="file"
        accept="video/mp4,video/quicktime"
        className="sr-only"
        disabled={busy || disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // allow picking the same file again after an error
          if (f) void upload(f);
        }}
      />
      {phase.kind === "checking" && <p className="text-sm text-muted">Checking the video…</p>}
      {phase.kind === "uploading" && (
        <div className="flex flex-col gap-1" aria-live="polite">
          <progress className="h-2 w-full accent-[#82a8cd]" max={100} value={phase.pct} aria-label="Upload progress" />
          <span className="text-xs text-muted">Uploading {phase.pct}%</span>
        </div>
      )}
      {phase.kind === "finishing" && <p className="text-sm text-muted">Finishing the upload…</p>}
      {phase.kind === "error" && <Alert tone="danger">{phase.message}</Alert>}
    </div>
  );
}
