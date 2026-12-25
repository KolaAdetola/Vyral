"use client";

/**
 * The composer's picked video: a muted player of the user's own file (no overlay or watermark
 * added), its name, length, size and resolution, and whether YouTube will treat it as a Short.
 * Works the same for a video just uploaded and one from the library: both play from
 * /api/videos/:id/preview, and the size is read from the player once its metadata loads.
 */
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { fmtDuration } from "@/lib/format";
import { YOUTUBE_FORMAT_LABEL, orientation, resolutionLabel, youtubeFormat, type VideoShape } from "@/lib/video-format";
import { Badge, buttonClass, cx } from "@/components/ui";

export function ComposerVideo({
  video,
  onReplace,
}: {
  video: { id: string; label: string; durationSec: number; sizeText?: string };
  onReplace: () => void;
}) {
  const [shape, setShape] = useState<{ id: string; size: Pick<VideoShape, "width" | "height"> } | null>(null);
  const size = shape?.id === video.id ? shape.size : {};
  const dims = { ...size, durationSec: video.durationSec };
  const format = youtubeFormat(dims);
  const resolution = resolutionLabel(dims);
  const wide = orientation(dims) === "landscape";
  const facts = [fmtDuration(video.durationSec), video.sizeText, resolution].filter(Boolean).join(" · ");

  return (
    <div className={cx("flex gap-4", wide ? "flex-col" : "flex-wrap items-start")}>
      <video
        key={video.id}
        src={`/api/videos/${video.id}/preview`}
        muted
        controls
        playsInline
        preload="metadata"
        aria-label={`Preview of ${video.label}`}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setShape({ id: video.id, size: { width: el.videoWidth, height: el.videoHeight } });
        }}
        className={cx(
          "shrink-0 border border-divider bg-black object-contain",
          wide ? "aspect-video w-full" : "aspect-9/16 w-[150px]",
        )}
      />
      <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
        <div className="font-heading text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{video.label}</div>
        <div className="text-[13px] text-muted tabular-nums">{facts}</div>
        {format ? (
          <Badge tone={format === "short" ? "accent" : "neutral"} className="self-start">
            {YOUTUBE_FORMAT_LABEL[format]}
          </Badge>
        ) : null}
        <button type="button" onClick={onReplace} className={buttonClass("ghost", "-ml-1.5 self-start")}>
          <RefreshCw size={16} aria-hidden />
          Replace
        </button>
      </div>
    </div>
  );
}
