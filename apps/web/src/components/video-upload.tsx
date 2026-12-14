"use client";

/**
 * Upload from design/source/app.dc.html: limit tags, a dashed drop zone, a progress card and an
 * error card that says what to do. The file is checked in the browser with the shared Zod schema,
 * uploaded straight to storage, then completed and re-validated by the server.
 */
import { useId, useState } from "react";
import { Ban, CircleAlert, CloudUpload, Film, HardDrive, Timer, WifiOff, type LucideIcon } from "lucide-react";
import { VIDEO_LIMITS, videoMetaSchema } from "@vywal/shared";
import { fmtDuration, fmtSize } from "@/lib/format";
import { postJson, putPart, readDuration } from "@/lib/upload-client";
import { Badge, Button, Corners, cx } from "@/components/ui";

export interface UploadedVideo {
  id: string;
  name: string;
  durationSec: number;
  mimeType: string;
  sizeText: string;
}

interface UploadError {
  icon: LucideIcon;
  title: string;
  message: string;
  retry?: File;
}

type Phase =
  | { kind: "idle" }
  | { kind: "checking"; file: File }
  | { kind: "uploading"; file: File; pct: number }
  | { kind: "finishing"; file: File }
  | { kind: "error"; error: UploadError };

const MAX_MB = Math.round(VIDEO_LIMITS.maxSizeBytes / (1024 * 1024));

/** Turn a failed check into the design's error card: what's wrong and what to do about it. */
function describeInvalid(file: File, path: string | undefined, durationSec: number): UploadError {
  if (path === "mimeType") {
    return {
      icon: Ban,
      title: "This file type isn't supported",
      message: `"${file.name}" isn't an MP4 or MOV file. Export it as MP4 from your editing app, then try again.`,
    };
  }
  if (path === "sizeBytes") {
    return {
      icon: HardDrive,
      title: "This video is too large",
      message: `"${file.name}" is ${fmtSize(file.size)}. The limit is ${MAX_MB} MB. Export it at 1080p or lower, or trim it, then try again.`,
    };
  }
  if (path === "durationSec" && durationSec > 0) {
    return {
      icon: Timer,
      title: `This video is longer than ${VIDEO_LIMITS.maxDurationSec} seconds`,
      message: `"${file.name}" is ${fmtDuration(durationSec)} long. Trim it to ${VIDEO_LIMITS.maxDurationSec} seconds or less, then upload it again.`,
    };
  }
  return { icon: CircleAlert, title: "This video can't be used", message: `"${file.name}" couldn't be read as a video.` };
}

export function VideoUpload({
  onUploaded,
  disabled,
  compact,
}: {
  onUploaded: (video: UploadedVideo) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const inputId = useId();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);

  async function upload(file: File) {
    let durationSec = 0;
    try {
      setPhase({ kind: "checking", file });
      durationSec = await readDuration(file).catch(() => 0);
      const meta = videoMetaSchema.safeParse({ mimeType: file.type, sizeBytes: file.size, durationSec });
      if (!meta.success) {
        setPhase({ kind: "error", error: describeInvalid(file, meta.error.issues[0]?.path[0]?.toString(), durationSec) });
        return;
      }
      const { videoId, uploadId, partUrl } = await postJson<{ videoId: string; uploadId: string; partUrl: string }>("/api/videos", {
        fileName: file.name,
        ...meta.data,
      });
      setPhase({ kind: "uploading", file, pct: 0 });
      const etag = await putPart(partUrl, file, (pct) => setPhase({ kind: "uploading", file, pct }));
      setPhase({ kind: "finishing", file });
      await postJson(`/api/videos/${videoId}/complete`, { uploadId, parts: [{ partNumber: 1, etag }] });
      setPhase({ kind: "idle" });
      onUploaded({
        id: videoId,
        name: file.name,
        durationSec: meta.data.durationSec,
        mimeType: meta.data.mimeType,
        sizeText: fmtSize(file.size),
      });
    } catch (e) {
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      setPhase({
        kind: "error",
        error: offline
          ? {
              icon: WifiOff,
              title: "Connection lost",
              message: "The upload stopped because the internet connection dropped. Try again when you're back online.",
              retry: file,
            }
          : { icon: CircleAlert, title: "The upload didn't finish", message: (e as Error).message, retry: file },
      });
    }
  }

  const pick = (f: File | undefined) => {
    if (f && !disabled) void upload(f);
  };

  if (phase.kind === "checking" || phase.kind === "uploading" || phase.kind === "finishing") {
    const pct = phase.kind === "uploading" ? phase.pct : phase.kind === "finishing" ? 100 : 0;
    const status =
      phase.kind === "checking"
        ? "Checking the video…"
        : phase.kind === "finishing"
          ? "Finishing the upload…"
          : `${fmtSize((phase.file.size * pct) / 100).replace(" MB", "")} of ${fmtSize(phase.file.size)}`;
    return (
      <div className="blueprint flex flex-col gap-3.5 p-[18px]" aria-live="polite">
        <Corners />
        <div className="flex items-center gap-3">
          <div
            aria-hidden
            className="h-14 w-[42px] shrink-0 bg-[repeating-linear-gradient(135deg,var(--color-surface)_0_6px,var(--color-divider)_6px_12px)]"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{phase.file.name}</div>
            <div className="text-[13px] text-muted">{status}</div>
          </div>
          <div className="font-heading text-xl leading-none font-semibold tabular-nums">{pct}%</div>
        </div>
        <div role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 bg-surface">
          <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[13px] text-muted">Keep this tab open until it reaches 100%.</span>
      </div>
    );
  }

  if (phase.kind === "error") {
    const { icon: Icon, title, message, retry } = phase.error;
    return (
      <div role="alert" className="flex flex-col gap-3 border border-err p-[18px]">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center bg-err-bg text-err">
            <Icon size={20} aria-hidden />
          </span>
          <div>
            <h4 className="mb-1">{title}</h4>
            <p className="text-sm text-pretty">{message}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {retry ? (
            <>
              <Button type="button" onClick={() => void upload(retry)}>
                Retry upload
              </Button>
              <Button type="button" variant="secondary" onClick={() => setPhase({ kind: "idle" })}>
                Cancel
              </Button>
            </>
          ) : (
            <Button type="button" onClick={() => setPhase({ kind: "idle" })}>
              Choose another file
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Badge className="gap-1.5 px-2.5 py-[5px] text-[13px]" icon={Film}>
          MP4 or MOV
        </Badge>
        <Badge className="gap-1.5 px-2.5 py-[5px] text-[13px]" icon={Timer}>
          Up to {VIDEO_LIMITS.maxDurationSec} seconds
        </Badge>
        <Badge className="gap-1.5 px-2.5 py-[5px] text-[13px]" icon={HardDrive}>
          Up to {MAX_MB} MB
        </Badge>
      </div>
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        className={cx(
          "flex flex-col items-center justify-center gap-3 border-[1.5px] border-dashed border-accent px-5 py-8 text-center",
          compact ? "min-h-44" : "min-h-[220px] md:min-h-[300px]",
          dragging ? "bg-accent/12" : "bg-accent/5",
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-accent/9",
        )}
      >
        <CloudUpload size={36} aria-hidden className="text-accent-700" />
        <span className="font-heading text-[22px] leading-tight font-semibold">
          <span className="md:hidden">Tap to choose a video</span>
          <span className="hidden md:inline">Drag a video here</span>
        </span>
        <span className="text-sm text-muted">
          <span className="md:hidden">From your gallery or files</span>
          <span className="hidden md:inline">or click to browse your files</span>
        </span>
      </label>
      <input
        id={inputId}
        type="file"
        accept="video/mp4,video/quicktime"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // allow picking the same file again after an error
          pick(f);
        }}
      />
    </div>
  );
}
