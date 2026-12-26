"use client";

/**
 * Stats' post picker, in place of the old row of cards: one combobox labelled "Post". The button
 * shows the chosen post. It opens a panel (a sheet on phones) with a title search, the newest posts
 * 30 at a time with "Load more", and a "Show removed" switch. Rows and the post's menu can remove a
 * post from Vywal (after a confirm) or restore it. The choice lives in the URL (?post=id).
 *
 * Keyboard: ArrowDown or Enter on the button opens it; arrows move through the posts, Enter picks
 * one, Escape closes and puts focus back on the button, and typing goes to the search.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { ArchiveRestore, ArchiveX, Check, ChevronDown, Ellipsis, LoaderCircle, Search, X } from "lucide-react";
import { STATS_SEARCH_MAX } from "@vywal/shared";
import type { StatsPostRow } from "@/lib/post-list";
import { REMOVE_CONFIRM, fmtWhen } from "@/lib/stats-view";
import { getJson, postJson } from "@/lib/upload-client";
import { Button, PlatformMark, Switch, cx } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";

type Page = { items: StatsPostRow[]; nextCursor: string | null };

const statsHref = (postId: string | null, removed: boolean) => {
  const q = new URLSearchParams();
  if (postId) q.set("post", postId);
  if (removed) q.set("removed", "1");
  const s = q.toString();
  return s ? `/app/stats?${s}` : "/app/stats";
};

const TONE: Record<StatsPostRow["status"]["tone"], string> = { ok: "text-muted", warn: "text-warn", muted: "text-muted" };

function Platforms({ list }: { list: StatsPostRow["platforms"] }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {list.map((p) => (
        <PlatformMark key={p} platform={p} size={14} />
      ))}
    </span>
  );
}

/** "YouTube and TikTok", for screen readers (the marks themselves are hidden). */
const platformWords = (list: StatsPostRow["platforms"]) =>
  list.map((p) => ({ YOUTUBE: "YouTube", TIKTOK: "TikTok", INSTAGRAM: "Instagram" })[p]).join(" and ");

export function StatsPostPicker({
  selected,
  selectedWhen,
  initial,
  showRemoved,
  canEdit,
}: {
  selected: StatsPostRow;
  /** The chosen post's date as the server rendered it, so the button never mismatches on hydration. */
  selectedWhen: string;
  initial: Page;
  showRemoved: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const ids = { label: useId(), value: useId(), panel: useId(), search: useId(), status: useId(), removed: useId() };
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [open, setOpen] = useState(false);
  // Search text and fetched pages belong to the server page they were made from (`for`): a new one
  // (another post, Show removed, a removal) quietly resets both, with no effect copying props.
  const [search, setSearch] = useState({ for: initial, q: "" });
  const [result, setResult] = useState<{ for: Page; q: string; page: Page } | null>(null);
  const query = search.for === initial ? search.q : "";
  const setQuery = (next: string | ((q: string) => string)) =>
    setSearch((s) => {
      const q = s.for === initial ? s.q : "";
      return { for: initial, q: typeof next === "function" ? next(q) : next };
    });
  const current = result && result.for === initial && result.q === query ? result.page : null;
  // While a search runs, the last list stays up.
  const page = current ?? (query === "" || result?.for !== initial ? initial : result.page);
  const searching = query !== "" && !current;
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<StatsPostRow | null>(null);
  // The confirm dialog is modal, so the trigger can't take focus until it has closed: closing it asks
  // for focus here, and the effect below hands it over once the dialog is gone.
  const refocus = useRef(false);
  const closeConfirm = () => {
    refocus.current = true;
    setConfirm(null);
  };
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: StatsPostRow } | null>(null);
  const [pending, startNav] = useTransition();
  const request = useRef(0);

  // Search: ask the server (500 posts stay fast), a quarter second after typing stops. With no
  // search text the server's first page is already on screen.
  useEffect(() => {
    if (query === "") return;
    const n = ++request.current;
    const t = setTimeout(async () => {
      try {
        const next = await getJson<Page>(`/api/stats/posts?${new URLSearchParams({ q: query, removed: showRemoved ? "1" : "0" })}`);
        if (n !== request.current) return;
        setResult({ for: initial, q: query, page: next });
        setLoadError(null);
      } catch (e) {
        if (n === request.current) setLoadError((e as Error).message);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query, showRemoved, initial]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (confirm || !refocus.current) return;
    refocus.current = false;
    triggerRef.current?.focus();
  }, [confirm]);

  // A click or tap outside closes the panel, without moving focus.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  function pick(row: StatsPostRow) {
    close();
    if (row.id === selected.id) return;
    startNav(() => router.push(statsHref(row.id, showRemoved), { scroll: false }));
  }

  async function loadMore() {
    if (!page.nextCursor) return;
    const n = ++request.current;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ q: query, removed: showRemoved ? "1" : "0", cursor: page.nextCursor });
      const next = await getJson<Page>(`/api/stats/posts?${params}`);
      if (n !== request.current) return;
      const focusAt = page.items.length;
      setResult({ for: initial, q: query, page: { items: [...page.items, ...next.items], nextCursor: next.nextCursor } });
      setLoadError(null);
      // Keep the keyboard where the new posts start.
      requestAnimationFrame(() => rowRefs.current[focusAt]?.focus());
    } catch (e) {
      if (n === request.current) setLoadError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  function setRemoved(on: boolean) {
    startNav(() => router.replace(statsHref(selected.id, on), { scroll: false }));
  }

  async function setArchived(row: StatsPostRow, archived: boolean) {
    setBusy(true);
    setActionError(null);
    try {
      await postJson(`/api/posts/${row.id}/archive`, { archived });
      // From the dialog, focus waits for it to close; from Undo or a row's Restore, it moves now.
      if (confirm) closeConfirm();
      else triggerRef.current?.focus();
      setNotice(archived ? { text: `Removed “${row.title}” from Vywal.`, undo: row } : { text: `Restored “${row.title}”.` });
      if (archived && row.id === selected.id && !showRemoved) {
        // The post on screen just left the list: open the default one instead.
        startNav(() => router.replace(statsHref(null, false), { scroll: false }));
      } else {
        startNav(() => router.refresh());
      }
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function askRemove(row: StatsPostRow) {
    setActionError(null);
    setOpen(false);
    setConfirm(row);
  }

  function onTriggerKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
    }
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      rowRefs.current[0]?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const first = page.items[0];
      if (first) pick(first);
    }
  }

  function onRowKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const rows = rowRefs.current.slice(0, page.items.length);
    const go = (n: number) => rows[Math.max(0, Math.min(rows.length - 1, n))]?.focus();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      go(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (i === 0) searchRef.current?.focus();
      else go(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(rows.length - 1);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      setQuery((q) => q.slice(0, -1));
      searchRef.current?.focus();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      // Typing anywhere in the list searches.
      e.preventDefault();
      setQuery((q) => (q + e.key).slice(0, STATS_SEARCH_MAX));
      searchRef.current?.focus();
    }
  }

  const status =
    searching
      ? "Searching…"
      : loadError
        ? loadError
        : page.items.length === 0
          ? query.trim()
            ? `No posts match “${query.trim()}”.`
            : showRemoved
              ? "No posts yet."
              : "No posts to show. Removed posts are hidden."
          : `${page.items.length}${page.nextCursor ? "+" : ""} post${page.items.length === 1 && !page.nextCursor ? "" : "s"}`;

  const now = new Date();

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={rootRef}
        className="relative flex flex-col gap-1"
        onBlur={(e) => {
          // Tabbing out of the panel closes it.
          if (open && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
        }}
      >
        <span id={ids.label} className="text-xs text-foreground/70">
          Post
        </span>
        <div className="flex items-stretch gap-2">
          <button
            ref={triggerRef}
            type="button"
            role="combobox"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={ids.panel}
            aria-labelledby={`${ids.label} ${ids.value}`}
            onClick={() => (open ? close() : setOpen(true))}
            onKeyDown={onTriggerKey}
            className={cx(
              "flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 border bg-field px-3 py-2 text-left",
              "hover:border-foreground/45 focus-visible:border-accent focus-visible:outline-offset-0",
              open ? "border-accent" : "border-divider",
            )}
          >
            <span id={ids.value} className="flex min-w-0 flex-1 flex-col leading-snug">
              <span className="truncate font-medium">{selected.title}</span>
              <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
                <Platforms list={selected.platforms} />
                <span className="sr-only">{platformWords(selected.platforms)},</span>
                <span className="truncate">
                  {selectedWhen}
                  {selected.archived ? " · Removed from Vywal" : ""}
                </span>
              </span>
            </span>
            {pending ? (
              <LoaderCircle size={18} aria-label="Loading" className="shrink-0 animate-spin text-muted motion-reduce:animate-none" />
            ) : (
              <ChevronDown size={18} aria-hidden className={cx("shrink-0 text-muted", open && "rotate-180")} />
            )}
          </button>
          <PostMenu
            row={selected}
            canEdit={canEdit}
            onRemove={() => askRemove(selected)}
            onRestore={() => setArchived(selected, false)}
          />
        </div>

        {open ? (
          <>
            {/* Phones: the panel is a sheet over a dimmed page. */}
            <div aria-hidden className="fixed inset-0 z-40 bg-neutral-100/55 sm:hidden" onClick={() => close(false)} />
            <div
              id={ids.panel}
              role="dialog"
              aria-label="Choose a post"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  close();
                }
              }}
              className={cx(
                "z-50 flex flex-col border border-divider bg-surface shadow-lg",
                "fixed inset-x-0 bottom-0 max-h-[85dvh] border-b-0",
                "sm:absolute sm:inset-x-0 sm:top-[calc(100%+4px)] sm:bottom-auto sm:max-h-[min(70dvh,540px)] sm:border-b",
              )}
            >
              <div className="flex items-center justify-between gap-2 px-3 pt-2 sm:hidden">
                <h2 className="text-lg">Choose a post</h2>
                <button
                  type="button"
                  onClick={() => close()}
                  aria-label="Close"
                  className="-mr-1 inline-flex size-11 cursor-pointer items-center justify-center hover:bg-accent/10"
                >
                  <X size={20} aria-hidden />
                </button>
              </div>
              <div className="flex flex-col gap-2 border-b border-divider p-3">
                <label htmlFor={ids.search} className="sr-only">
                  Search posts by title
                </label>
                <div className="relative">
                  <Search size={16} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
                  <input
                    ref={searchRef}
                    id={ids.search}
                    type="search"
                    value={query}
                    maxLength={STATS_SEARCH_MAX}
                    onChange={(e) => {
                      setLoadError(null);
                      setQuery(e.target.value);
                    }}
                    onKeyDown={onSearchKey}
                    placeholder="Search by title"
                    autoComplete="off"
                    aria-describedby={ids.status}
                    className={cx(
                      "w-full min-h-11 border border-divider bg-field py-1.5 pr-2.5 pl-8 text-[15px] text-foreground caret-accent",
                      "placeholder:text-muted hover:border-foreground/45 focus-visible:border-accent focus-visible:outline-offset-0",
                    )}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <Switch id={ids.removed} label="Show removed" checked={showRemoved} onChange={setRemoved} />
                  <p id={ids.status} role="status" aria-live="polite" className={cx("text-[13px]", loadError ? "text-err" : "text-muted")}>
                    {status}
                  </p>
                </div>
              </div>

              <ul aria-label="Posts, newest first" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
                {page.items.map((row, i) => {
                  const on = row.id === selected.id;
                  return (
                    <li key={row.id} className="flex items-stretch">
                      <button
                        ref={(el) => {
                          rowRefs.current[i] = el;
                        }}
                        type="button"
                        aria-current={on ? "true" : undefined}
                        onClick={() => pick(row)}
                        onKeyDown={(e) => onRowKey(e, i)}
                        className={cx(
                          "flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2 pr-1 pl-3 text-left",
                          "hover:bg-foreground/7 focus-visible:bg-foreground/7 focus-visible:outline-offset-[-2px]",
                          on && "bg-accent/9",
                        )}
                      >
                        <span className="flex size-4 shrink-0 items-center justify-center text-accent">
                          {on ? <Check size={16} aria-hidden /> : null}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col leading-snug">
                          <span className={cx("truncate font-medium", row.archived && "text-muted")}>{row.title}</span>
                          <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
                            <Platforms list={row.platforms} />
                            <span className="sr-only">{platformWords(row.platforms)},</span>
                            <span className={cx("truncate", TONE[row.status.tone])}>{row.status.label}</span>
                            <span aria-hidden className="text-muted">
                              ·
                            </span>
                            <span className="shrink-0 text-muted">{fmtWhen(new Date(row.createdAt), now)}</span>
                          </span>
                        </span>
                      </button>
                      {canEdit ? (
                        row.archived ? (
                          <RowAction label={`Restore “${row.title}”`} disabled={busy} onClick={() => setArchived(row, false)}>
                            <ArchiveRestore size={18} aria-hidden />
                          </RowAction>
                        ) : (
                          <RowAction label={`Remove “${row.title}” from Vywal`} onClick={() => askRemove(row)}>
                            <ArchiveX size={18} aria-hidden />
                          </RowAction>
                        )
                      ) : null}
                    </li>
                  );
                })}
              </ul>

              {page.nextCursor ? (
                <div className="border-t border-divider p-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="w-full"
                  >
                    {loadingMore ? <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
                    {loadingMore ? "Loading…" : "Load more"}
                  </Button>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <div role="status" aria-live="polite" className="empty:hidden">
        {notice ? (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <span className="min-w-0">{notice.text}</span>
            {notice.undo && canEdit ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => notice.undo && setArchived(notice.undo, false)}
                className="inline-flex min-h-11 cursor-pointer items-center px-1 font-semibold text-accent underline-offset-4 hover:underline disabled:opacity-50"
              >
                Undo
              </button>
            ) : null}
          </p>
        ) : null}
      </div>

      <Dialog
        open={confirm !== null}
        onClose={() => {
          closeConfirm();
        }}
        title="Remove this post from Vywal?"
      >
        {confirm ? (
          <div className="flex flex-col gap-4">
            <p className="font-medium text-pretty">{confirm.title}</p>
            <p className="text-pretty text-muted">{REMOVE_CONFIRM}</p>
            {actionError ? (
              <p role="alert" className="text-sm text-err">
                {actionError}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  closeConfirm();
                }}
              >
                Cancel
              </Button>
              <Button type="button" variant="danger" disabled={busy} onClick={() => setArchived(confirm, true)}>
                {busy ? <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : null}
                Remove from Vywal
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

function RowAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex w-12 shrink-0 cursor-pointer items-center justify-center text-muted hover:bg-foreground/7 hover:text-foreground focus-visible:outline-offset-[-2px] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** The chosen post's menu: its details page, and Remove from Vywal or Restore. */
function PostMenu({
  row,
  canEdit,
  onRemove,
  onRestore,
}: {
  row: StatsPostRow;
  canEdit: boolean;
  onRemove: () => void;
  onRestore: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ids = { button: useId(), menu: useId() };
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function onItemKey(e: KeyboardEvent<HTMLElement>, i: number) {
    const items = itemRefs.current.filter((x): x is HTMLElement => !!x);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  const itemClass =
    "flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-[15px] text-foreground no-underline hover:bg-foreground/7 focus-visible:bg-foreground/7 focus-visible:outline-offset-[-2px]";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        id={ids.button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? ids.menu : undefined}
        aria-label="Post actions"
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cx(
          "inline-flex h-full min-h-14 w-12 cursor-pointer items-center justify-center border text-foreground hover:bg-foreground/7",
          open ? "border-accent" : "border-divider",
        )}
      >
        <Ellipsis size={20} aria-hidden />
      </button>
      {open ? (
        <ul
          id={ids.menu}
          role="menu"
          aria-labelledby={ids.button}
          className="absolute top-[calc(100%+4px)] right-0 z-30 flex w-60 flex-col border border-divider bg-surface py-1 shadow-lg"
        >
          <li role="none">
            <Link
              ref={(el) => {
                itemRefs.current[0] = el;
              }}
              role="menuitem"
              href={`/app/posts/${row.id}`}
              onKeyDown={(e) => onItemKey(e, 0)}
              className={itemClass}
            >
              Post details
            </Link>
          </li>
          {canEdit ? (
            <li role="none">
              <button
                ref={(el) => {
                  itemRefs.current[1] = el;
                }}
                type="button"
                role="menuitem"
                onKeyDown={(e) => onItemKey(e, 1)}
                onClick={() => {
                  setOpen(false);
                  if (row.archived) {
                    buttonRef.current?.focus();
                    onRestore();
                  } else onRemove();
                }}
                className={itemClass}
              >
                {row.archived ? <ArchiveRestore size={18} aria-hidden /> : <ArchiveX size={18} aria-hidden />}
                {row.archived ? "Restore" : "Remove from Vywal"}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
