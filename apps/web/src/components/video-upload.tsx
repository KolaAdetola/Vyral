"use client";

/**
 * Upload from design/source/app.dc.html: limit tags, a dashed drop zone, a progress card and an
 * error card that says what to do. The file is checked in the browser with the shared Zod schema,
 * then sent straight to storage in 8 MB parts, 3 at a time, with per-part retry
 * (lib/upload-engine.ts). A dropped connection pauses the upload; after a refresh, picking the same
 * file again sends only the missing parts. The server completes and re-validates it.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Ban, CircleAlert, CloudUpload, Film, HardDrive, History, Timer, WifiOff, type LucideIcon } from "lucide-react";
import { planParts, VIDEO_LIMITS, videoMetaSchema } from "@vywal/shared";
import { fmtDuration, fmtSize } from "@/lib/format";
import { getJson, postJson, putBlob, readDuration } from "@/lib/upload-client";
import { runUpload, UploadCancelled } from "@/lib/upload-engine";
import { connectionType, reportUpload, type UploadOutcome } from "@/lib/upload-telemetry";
import { createResumeStore, fingerprint, type PendingUpload, type ResumeStore } from "@/lib/upload-resume";
import { captureThumbnail, sendThumbnail } from "@/lib/thumbnail-capture";
import { keepScreenAwake } from "@/lib/wake-lock";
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
  | { kind: "uploading"; file: File; bytes: number; paused: boolean }
  | { kind: "finishing"; file: File }
  | { kind: "error"; error: UploadError };

type StartResponse = { videoId: string; partSizeBytes: number; partCount: number };
type PartsResponse = { state: "READY" } | { state: "UPLOADING"; partSizeBytes: number; partCount: number; uploaded: number[] };

const pctOf = (bytes: number, size: number) => (size > 0 ? Math.floor((bytes / size) * 100) : 0);

/** Resolves on the next "online" event, or when the user taps Retry. */
function onlineWaiter(nudges: Set<() => void>) {
  return (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const done = () => {
        window.removeEventListener("online", done);
        nudges.delete(done);
        resolve();
      };
      window.addEventListener("online", done);
      nudges.add(done);
      signal.addEventListener("abort", () => {
        window.removeEventListener("online", done);
        nudges.delete(done);
        reject(new UploadCancelled());
      }, { once: true });
    });
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new UploadCancelled());
    }, { once: true });
  });
}

/** Cancel an upload on the server. Best effort: R2 also drops unfinished uploads after a week. */
const abortOnServer = (videoId: string) => postJson(`/api/videos/${videoId}/abort`, {}).catch(() => {});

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
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const resume = useRef<ResumeStore | null>(null);
  const active = useRef<{ controller: AbortController; videoId: string | null; fp: string } | null>(null);
  const nudges = useRef(new Set<() => void>());
  /** The captured frame, shown in the progress card (an object URL, revoked when replaced). */
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => (thumb ? () => URL.revokeObjectURL(thumb) : undefined), [thumb]);

  const refreshPending = useCallback(() => setPending(resume.current?.list() ?? []), []);
  useEffect(() => {
    resume.current = createResumeStore();
    refreshPending();
  }, [refreshPending]);

  // Leaving the page mid-upload loses the in-memory file; ask first.
  const busy = phase.kind === "uploading" || phase.kind === "finishing";
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // A phone that locks its screen mid-upload can stop the upload; keep it on until it's done.
  useEffect(() => (busy ? keepScreenAwake() : undefined), [busy]);

  /** Reuse the unfinished upload for this file if the server still has it; otherwise start one. */
  async function openSession(file: File, fp: string, meta: { mimeType: string; sizeBytes: number; durationSec: number }) {
    const store = resume.current;
    const saved = store?.find(fp);
    if (saved) {
      try {
        const parts = await getJson<PartsResponse>(`/api/videos/${saved.videoId}/parts`);
        if (parts.state === "READY") return { videoId: saved.videoId, ready: true as const };
        if (planParts(file.size, parts.partSizeBytes).count === parts.partCount) {
          return { videoId: saved.videoId, partSizeBytes: parts.partSizeBytes, done: parts.uploaded, ready: false as const };
        }
      } catch (e) {
        if ((e as { status?: number }).status === undefined) throw e; // offline: let the caller retry
      }
      store?.remove(fp); // gone, expired or another workspace's: start fresh
    }
    const started = await postJson<StartResponse>("/api/videos", { fileName: file.name, ...meta });
    store?.save({ fingerprint: fp, videoId: started.videoId, name: file.name, sizeBytes: file.size, pct: 0 });
    return { videoId: started.videoId, partSizeBytes: started.partSizeBytes, done: [] as number[], ready: false as const };
  }

  async function upload(file: File) {
    let durationSec = 0;
    const fp = fingerprint(file);
    const controller = new AbortController();
    active.current = { controller, videoId: null, fp };
    // For the upload speed and failure-rate span: set once bytes start moving.
    let attempt: { startedAt: number; doneBytes: number; bytes: number; resumed: boolean } | null = null;
    const report = (outcome: UploadOutcome) => {
      if (!attempt) return;
      reportUpload({
        outcome,
        sizeBytes: file.size,
        bytesSent: Math.max(0, (outcome === "ok" ? file.size : attempt.bytes) - attempt.doneBytes),
        resumed: attempt.resumed,
        startedAt: attempt.startedAt,
        endedAt: Date.now(),
        connection: connectionType(),
      });
      attempt = null;
    };
    try {
      setPhase({ kind: "checking", file });
      durationSec = await readDuration(file).catch(() => 0);
      const meta = videoMetaSchema.safeParse({ mimeType: file.type, sizeBytes: file.size, durationSec });
      if (!meta.success) {
        setPhase({ kind: "error", error: describeInvalid(file, meta.error.issues[0]?.path[0]?.toString(), durationSec) });
        return;
      }
      // The thumbnail is captured alongside the upload and never holds it up.
      setThumb(null);
      const frame = captureThumbnail(file);
      void frame.then((blob) => {
        if (blob && active.current?.controller === controller) setThumb(URL.createObjectURL(blob));
      });

      const session = await openSession(file, fp, meta.data);
      active.current.videoId = session.videoId;
      void frame.then((blob) => (blob ? sendThumbnail(session.videoId, blob) : false));

      if (!session.ready) {
        const plan = planParts(file.size, session.partSizeBytes);
        let paused = false;
        let bytes = 0;
        const doneBytes = session.done.reduce((sum, n) => sum + plan.sizeOf(n), 0);
        attempt = { startedAt: Date.now(), doneBytes, bytes: doneBytes, resumed: session.done.length > 0 };
        const show = () => setPhase({ kind: "uploading", file, bytes, paused });
        show();
        await runUpload(
          {
            size: file.size,
            partSize: session.partSizeBytes,
            done: session.done,
            signal: controller.signal,
            onProgress: (b) => {
              bytes = b;
              if (attempt) attempt.bytes = b;
              show();
            },
            onPause: (p) => {
              paused = p;
              show();
            },
            onPartDone: () => resume.current?.setPct(fp, pctOf(bytes, file.size)),
          },
          {
            signParts: async (partNumbers) =>
              (await postJson<{ urls: { partNumber: number; url: string }[] }>(`/api/videos/${session.videoId}/parts`, { partNumbers })).urls,
            putPart: (url, n, onBytes, signal) => {
              const { start, end } = plan.range(n);
              return putBlob(url, file.slice(start, end), onBytes, signal);
            },
            isOnline: () => navigator.onLine,
            waitForOnline: onlineWaiter(nudges.current),
            sleep,
            now: Date.now,
            random: Math.random,
          },
        );
        setPhase({ kind: "finishing", file });
        await postJson(`/api/videos/${session.videoId}/complete`, {});
        report("ok");
      }

      resume.current?.remove(fp);
      refreshPending();
      setPhase({ kind: "idle" });
      setThumb(null);
      onUploaded({
        id: session.videoId,
        name: file.name,
        durationSec: meta.data.durationSec,
        mimeType: meta.data.mimeType,
        sizeText: fmtSize(file.size),
      });
    } catch (e) {
      if (e instanceof UploadCancelled || controller.signal.aborted) return;
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      report(offline ? "offline" : "failed");
      setPhase({
        kind: "error",
        error: offline
          ? {
              icon: WifiOff,
              title: "Connection lost",
              message: "The upload stopped because the internet connection dropped. Your progress is saved. Tap Retry when you're back online.",
              retry: file,
            }
          : { icon: CircleAlert, title: "The upload didn't finish", message: `${(e as Error).message} Your progress is saved, so Retry carries on from where it stopped.`, retry: file },
      });
    } finally {
      if (active.current?.controller === controller) active.current = null;
    }
  }

  function cancel() {
    const a = active.current;
    active.current = null;
    a?.controller.abort();
    if (a?.videoId) void abortOnServer(a.videoId);
    if (a) resume.current?.remove(a.fp);
    refreshPending();
    setPhase({ kind: "idle" });
  }

  /** "Cancel" on the error card: forget the upload for this file too. */
  function discardFile(file: File) {
    const saved = resume.current?.find(fingerprint(file));
    if (saved) {
      void abortOnServer(saved.videoId);
      resume.current?.remove(saved.fingerprint);
    }
    refreshPending();
    setPhase({ kind: "idle" });
  }

  function discardPending(p: PendingUpload) {
    void abortOnServer(p.videoId);
    resume.current?.remove(p.fingerprint);
    refreshPending();
  }

  const pick = (f: File | undefined) => {
    if (f && !disabled) void upload(f);
  };

  if (phase.kind === "uploading" && phase.paused) {
    const pct = pctOf(phase.bytes, phase.file.size);
    return (
      <div role="alert" className="flex flex-col gap-3 border border-err p-[18px]">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center bg-err-bg text-err">
            <WifiOff size={20} aria-hidden />
          </span>
          <div>
            <h4 className="mb-1">Connection lost</h4>
            <p className="text-sm text-pretty">
              Your upload paused at {pct}% because the internet connection dropped. Your progress is saved. It
              continues by itself when you&apos;re back online.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button type="button" onClick={() => [...nudges.current].forEach((wake) => wake())}>
            Retry
          </Button>
          <Button type="button" variant="secondary" onClick={cancel}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  if (phase.kind === "checking" || phase.kind === "uploading" || phase.kind === "finishing") {
    const pct = phase.kind === "uploading" ? pctOf(phase.bytes, phase.file.size) : phase.kind === "finishing" ? 100 : 0;
    const status =
      phase.kind === "checking"
        ? "Checking the video…"
        : phase.kind === "finishing"
          ? "Finishing the upload…"
          : `${fmtSize(phase.bytes).replace(" MB", "")} of ${fmtSize(phase.file.size)}`;
    return (
      <div className="blueprint flex flex-col gap-3.5 p-[18px]" aria-live="polite">
        <Corners />
        <div className="flex items-center gap-3">
          {thumb ? (
            // An object URL from the user's own file, so next/image adds nothing here.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="h-14 w-[42px] shrink-0 border border-divider object-cover" />
          ) : (
            <div
              aria-hidden
              className="h-14 w-[42px] shrink-0 bg-[repeating-linear-gradient(135deg,var(--color-surface)_0_6px,var(--color-divider)_6px_12px)]"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{phase.file.name}</div>
            <div className="text-[13px] text-muted">{status}</div>
          </div>
          <div className="font-heading text-xl leading-none font-semibold tabular-nums">{pct}%</div>
        </div>
        <div role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 bg-surface">
          <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] text-muted">Keep this tab open until it reaches 100%.</span>
          {phase.kind === "uploading" ? (
            <Button type="button" variant="secondary" className="min-h-10 text-sm" onClick={cancel}>
              Cancel
            </Button>
          ) : null}
        </div>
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
              <Button type="button" variant="secondary" onClick={() => discardFile(retry)}>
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
      {pending.map((p) => (
        <div key={p.fingerprint} className="flex items-start gap-3 border border-divider p-3.5" role="status">
          <History size={18} aria-hidden className="mt-0.5 shrink-0 text-accent-700" />
          <p className="min-w-0 flex-1 text-sm text-pretty">
            <span className="font-medium break-all">&ldquo;{p.name}&rdquo;</span> didn&apos;t finish ({p.pct}%). Choose the
            same file to continue.
          </p>
          <Button type="button" variant="ghost" className="min-h-10 text-sm" onClick={() => discardPending(p)}>
            Discard
          </Button>
        </div>
      ))}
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
