"use client";

/**
 * The library grid from design/source/app.dc.html: search, video cards (thumbnail, duration,
 * title, status, date) and the delete confirmation. The server sends the list; search filters it
 * here, so typing is instant on a slow connection.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Search, Trash2 } from "lucide-react";
import { LIBRARY_GRID, matchesSearch, type LibraryItem, type LibraryStatus } from "@/lib/library-view";
import { fmtDate, fmtDuration } from "@/lib/format";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, Button, Input, type Tone } from "@/components/ui";

const STATUS: Record<LibraryStatus, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "accent" },
  uploading: { label: "Uploading", tone: "warn" },
  posted: { label: "Posted", tone: "ok" },
  failed: { label: "Upload failed", tone: "err" },
};

function Thumbnail({ item }: { item: LibraryItem }) {
  return (
    <span className="relative block aspect-3/4 overflow-hidden bg-[repeating-linear-gradient(135deg,var(--color-surface)_0_6px,var(--color-hairline)_6px_12px)]">
      {item.hasThumbnail ? (
        // A short-lived signed URL behind a redirect, so next/image's optimiser can't fetch it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/videos/${item.id}/thumbnail`}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      ) : null}
      {item.durationSec ? (
        <span className="absolute right-1.5 bottom-1.5 bg-black/72 px-1.5 py-0.5 text-xs text-white">
          {fmtDuration(item.durationSec)}
        </span>
      ) : null}
    </span>
  );
}

export function LibraryGrid({ items, canEdit }: { items: LibraryItem[]; canEdit: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<LibraryItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const visible = useMemo(
    () => items.filter((i) => !removed.has(i.id) && matchesSearch(i, query)),
    [items, removed, query],
  );

  const close = () => {
    if (pending) return;
    setConfirm(null);
    setError(null);
  };

  const remove = (item: LibraryItem) =>
    start(async () => {
      setError(null);
      const res = await fetch(`/api/videos/${item.id}`, { method: "DELETE" }).catch(() => null);
      if (res?.ok) {
        setRemoved((s) => new Set(s).add(item.id));
        setConfirm(null);
        router.refresh();
        return;
      }
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "The video couldn't be deleted. Check your connection and try again.");
    });

  return (
    <>
      <div className="relative text-muted">
        <Search size={20} aria-hidden className="pointer-events-none absolute top-3 left-3" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search videos"
          aria-label="Search videos"
          className="pl-[42px]"
        />
      </div>

      {visible.length === 0 ? (
        <div className="py-8 text-center text-muted">
          No videos match &quot;{query}&quot;.{" "}
          <Button type="button" variant="ghost" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <ul className={LIBRARY_GRID}>
          {visible.map((item) => {
            const st = STATUS[item.status];
            return (
              <li key={item.id} className="flex flex-col border border-divider">
                {item.canPost ? (
                  <Link href={`/app/posts/new?video=${item.id}`} aria-label={`Post “${item.title}”`}>
                    <Thumbnail item={item} />
                  </Link>
                ) : (
                  <Thumbnail item={item} />
                )}
                <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                  <div className="line-clamp-2 text-sm leading-snug font-medium break-words">{item.title}</div>
                  <div className="mt-auto flex items-center gap-1.5">
                    <Badge tone={st.tone} className="px-1.5 py-0.5">
                      {st.label}
                    </Badge>
                    <span className="flex-1 text-xs text-muted">{fmtDate(new Date(item.createdAt))}</span>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => setConfirm(item)}
                        aria-label={`Delete “${item.title}”`}
                        className="inline-flex size-9 cursor-pointer items-center justify-center text-muted hover:bg-accent/10 hover:text-foreground"
                      >
                        <Trash2 size={16} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={confirm !== null} onClose={close} title={confirm ? `Delete “${confirm.title}”?` : ""} showClose={false}>
        <p className="text-sm">
          This removes the video from your Vywal library. Posts already on YouTube or TikTok stay live.
        </p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" variant="danger" disabled={pending} onClick={() => confirm && remove(confirm)}>
            {pending ? "Deleting…" : "Delete video"}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
