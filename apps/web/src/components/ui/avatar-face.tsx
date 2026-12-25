"use client";

/**
 * The picture inside an <Avatar>: the platform's image, or initials on an accent tint when there
 * is none or it fails to load. A broken-image icon must never show: TikTok's avatar URLs are
 * signed and expire (the CDN then answers 403), and a stored copy can go stale between refreshes.
 */
import { useState } from "react";
import { initials } from "./initials";

export function AvatarFace({ src, name, size }: { src?: string | null; name: string; size: number }) {
  // Remember WHICH url failed, so a new url (after a profile refresh) gets its own try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && failedSrc !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- platform CDN avatars: no remote image config, no proxying
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        // Platform CDNs may refuse hotlinks that carry another site's referrer.
        referrerPolicy="no-referrer"
        className="size-full object-cover"
        onError={() => setFailedSrc(src)}
        // An image that failed before hydration never fires React's onError: check once it's attached.
        ref={(img) => {
          if (img && img.complete && img.naturalWidth === 0) setFailedSrc(src);
        }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-flex size-full items-center justify-center bg-accent-100 font-semibold text-accent-800"
      style={{ fontSize: Math.round(size * 0.36) }}
    >
      {initials(name)}
    </span>
  );
}
