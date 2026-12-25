"use client";

/**
 * The composer's hashtag helper: chips typed or pasted under the shared caption, saved sets and the
 * workspace's recent hashtags. Nothing is ever added without the user typing, pasting or clicking,
 * and nothing here fetches or suggests tags. Each platform card shows where the chips end up.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  HASHTAG_HELP,
  HASHTAG_SETS_MAX,
  HASHTAG_SET_NAME_MAX,
  HASHTAGS_MAX,
  addHashtags,
  parseHashtags,
} from "@vywal/shared";
import type { HashtagSetView } from "@/lib/hashtag-store";
import { Input, buttonClass } from "./ui";

async function sendJson<T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data as T;
}

const list = (tags: string[]) => tags.map((t) => `#${t}`).join(", ");

export function HashtagField({
  tags,
  onChange,
  sets,
  onSetsChange,
  recent,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  sets: HashtagSetView[];
  onSetsChange: (sets: HashtagSetView[]) => void;
  recent: string[];
}) {
  const ids = { input: useId(), help: useId(), status: useId(), count: useId(), setName: useId(), setError: useId() };
  const [draft, setDraft] = useState("");
  // One visible status line, also read out by screen readers: what was added, removed or refused.
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState<string | null>(null); // the set name being typed, or null
  const [managing, setManaging] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Where the keyboard goes after a chip is removed, applied once the list has re-rendered.
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (focusAt.current === null) return;
    const i = focusAt.current;
    focusAt.current = null;
    // The next chip, else the previous one, else the input.
    const chips = chipsRef.current?.querySelectorAll<HTMLButtonElement>("button[data-chip]") ?? [];
    (chips[Math.min(i, chips.length - 1)] ?? inputRef.current)?.focus();
  }, [tags]);

  function add(incoming: string[], from?: string) {
    if (!incoming.length) {
      setStatus("Hashtags can only have letters, numbers and underscores.");
      return;
    }
    const r = addHashtags(tags, incoming);
    if (r.added.length) onChange(r.tags);
    const parts: string[] = [];
    if (r.added.length) parts.push(from ? `Added ${r.added.length} from ${from}.` : `Added ${list(r.added)}.`);
    if (r.duplicates && !r.added.length) parts.push(incoming.length === 1 ? `#${incoming[0]} is already added.` : "Those are already added.");
    if (r.overLimit) parts.push(`You can add up to ${HASHTAGS_MAX} hashtags.`);
    setStatus(parts.join(" "));
  }

  function commit(text: string) {
    if (!text.trim()) return;
    add(parseHashtags(text));
    setDraft("");
  }

  function remove(i: number, focusAfter = false) {
    const tag = tags[i];
    onChange(tags.filter((_, j) => j !== i));
    setStatus(`Removed #${tag}.`);
    if (focusAfter) focusAt.current = i;
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      commit(draft);
    } else if (e.key === "Backspace" && !draft && tags.length) {
      e.preventDefault();
      remove(tags.length - 1);
    }
  }

  function onInput(value: string) {
    // Space or comma ends a tag. Handled here, not in onKeyDown, because phone keyboards don't
    // report those keys reliably.
    const cut = Math.max(value.lastIndexOf(" "), value.lastIndexOf(","));
    if (cut >= 0) {
      commit(value.slice(0, cut));
      setDraft(value.slice(cut + 1));
    } else setDraft(value);
  }

  async function saveSet() {
    const name = (saving ?? "").trim();
    if (!name) {
      setSetError("Give the set a name.");
      return;
    }
    setBusy(true);
    setSetError(null);
    try {
      const { set } = await sendJson<{ set: HashtagSetView }>("POST", "/api/hashtags/sets", { name, tags });
      onSetsChange([...sets, set]);
      setSaving(null);
      setStatus(`Saved ${tags.length} hashtag${tags.length === 1 ? "" : "s"} as "${set.name}".`);
    } catch (e) {
      setSetError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name) {
      setSetError("Give the set a name.");
      return;
    }
    setBusy(true);
    setSetError(null);
    try {
      await sendJson("PATCH", `/api/hashtags/sets/${renaming.id}`, { name });
      onSetsChange(sets.map((s) => (s.id === renaming.id ? { ...s, name } : s)));
      setRenaming(null);
      setStatus(`Renamed the set to "${name}".`);
    } catch (e) {
      setSetError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteSet(set: HashtagSetView) {
    setBusy(true);
    setSetError(null);
    try {
      await sendJson("DELETE", `/api/hashtags/sets/${set.id}`);
      onSetsChange(sets.filter((s) => s.id !== set.id));
      setConfirmDelete(null);
      setStatus(`Deleted the set "${set.name}".`);
    } catch (e) {
      setSetError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const recentToShow = recent.filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()));
  const linkButton = "inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-sm text-accent-700 underline-offset-2 hover:underline";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={ids.input} className="block text-xs text-foreground/70">
          Hashtags (optional)
        </label>
        <span id={ids.count} className="text-xs text-muted tabular-nums">
          {tags.length} of {HASHTAGS_MAX}
        </span>
      </div>

      {/* Chips and the input share one field, like a tag input; the field gets the focus ring. */}
      <div
        className="flex min-h-11 flex-wrap items-center gap-1.5 border border-divider bg-field p-1.5 hover:border-foreground/45 focus-within:border-accent"
        onClick={(e) => {
          if (e.target === e.currentTarget) inputRef.current?.focus();
        }}
      >
        {tags.length ? (
          <ul ref={chipsRef} aria-label="Hashtags added" className="contents">
            {tags.map((tag, i) => (
              <li key={tag.toLowerCase()} className="contents">
                <button
                  type="button"
                  data-chip
                  aria-label={`Remove #${tag}`}
                  title="Remove"
                  onClick={() => remove(i, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Delete" || e.key === "Backspace") {
                      e.preventDefault();
                      remove(i, true);
                    }
                  }}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 border border-divider bg-surface px-2.5 text-sm hover:border-foreground/45"
                >
                  <span className="truncate">#{tag}</span>
                  <X size={14} aria-hidden className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <input
          ref={inputRef}
          id={ids.input}
          value={draft}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={onInputKey}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (/[\s,#]/.test(text)) {
              e.preventDefault();
              commit(draft + text);
            }
          }}
          onBlur={() => commit(draft)}
          placeholder={tags.length ? "Add another" : "Type a hashtag and press Enter"}
          enterKeyHint="done"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={200}
          aria-describedby={`${ids.help} ${ids.status} ${ids.count}`}
          className="min-h-11 min-w-[10rem] flex-1 bg-transparent px-1.5 text-[15px] text-foreground caret-accent outline-none placeholder:text-muted"
        />
      </div>
      <p id={ids.help} className="text-[13px] text-muted">
        {HASHTAG_HELP} Press Enter, space or comma after each one.
      </p>
      <p id={ids.status} role="status" aria-live="polite" className="min-h-5 text-[13px] text-foreground/80">
        {status}
      </p>

      {recentToShow.length ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-foreground/70">Recent</span>
          <div className="flex flex-wrap gap-1.5">
            {recentToShow.map((t) => (
              <button
                key={t.toLowerCase()}
                type="button"
                aria-label={`Add #${t}`}
                onClick={() => add([t])}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 border border-dashed border-divider px-2.5 text-sm text-foreground/85 hover:border-foreground/45"
              >
                <Plus size={14} aria-hidden className="text-muted" />#{t}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {sets.length || tags.length ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-foreground/70">Saved sets</span>
          {sets.length ? (
            <div className="flex flex-wrap gap-1.5">
              {sets.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Add the hashtags from ${s.name}: ${list(s.tags)}`}
                  title={list(s.tags)}
                  onClick={() => add(s.tags, s.name)}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 border border-divider px-3 text-sm hover:border-foreground/45"
                >
                  <span className="truncate font-medium">{s.name}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{s.tags.length}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted">Save these hashtags as a set to add them in one click next time.</p>
          )}

          <div className="flex flex-wrap items-center gap-x-3">
            {tags.length && saving === null && sets.length < HASHTAG_SETS_MAX ? (
              <button type="button" className={linkButton} onClick={() => { setSaving(""); setSetError(null); }}>
                <Plus size={15} aria-hidden />
                Save these as a set
              </button>
            ) : null}
            {tags.length && sets.length >= HASHTAG_SETS_MAX ? (
              <span className="text-[13px] text-muted">You have {HASHTAG_SETS_MAX} sets, the most you can keep. Delete one to save another.</span>
            ) : null}
            {sets.length ? (
              <button type="button" aria-expanded={managing} className={linkButton} onClick={() => { setManaging((m) => !m); setRenaming(null); setConfirmDelete(null); setSetError(null); }}>
                <Pencil size={15} aria-hidden />
                {managing ? "Done managing sets" : "Rename or delete sets"}
              </button>
            ) : null}
          </div>

          {saving !== null ? (
            <form
              className="flex flex-col gap-1.5 border border-divider p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void saveSet();
              }}
            >
              <label htmlFor={ids.setName} className="block text-xs text-foreground/70">
                Set name
              </label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id={ids.setName}
                  autoFocus
                  value={saving}
                  maxLength={HASHTAG_SET_NAME_MAX}
                  onChange={(e) => setSaving(e.target.value)}
                  placeholder="e.g. Campus life"
                  aria-invalid={!!setError || undefined}
                  aria-describedby={setError ? ids.setError : undefined}
                  className="min-w-0 flex-[1_1_12rem]"
                />
                <button type="submit" disabled={busy} className={buttonClass("secondary")}>
                  <Check size={16} aria-hidden />
                  Save set
                </button>
                <button type="button" className={buttonClass("ghost")} onClick={() => { setSaving(null); setSetError(null); }}>
                  Cancel
                </button>
              </div>
              <span className="text-[13px] text-muted">Saves {list(tags)}.</span>
              {setError ? (
                <p id={ids.setError} className="text-[13px] text-err">
                  {setError}
                </p>
              ) : null}
            </form>
          ) : null}

          {managing ? (
            <ul aria-label="Saved hashtag sets" className="flex flex-col border border-divider">
              {sets.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 border-b border-divider px-3 py-2 last:border-b-0">
                  {renaming?.id === s.id ? (
                    <form
                      className="flex flex-1 flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void rename();
                      }}
                    >
                      <Input
                        autoFocus
                        aria-label={`New name for ${s.name}`}
                        value={renaming.name}
                        maxLength={HASHTAG_SET_NAME_MAX}
                        onChange={(e) => setRenaming({ id: s.id, name: e.target.value })}
                        aria-invalid={!!setError || undefined}
                        aria-describedby={setError ? ids.setError : undefined}
                        className="min-w-0 flex-[1_1_12rem]"
                      />
                      <button type="submit" disabled={busy} className={buttonClass("secondary")}>
                        Save
                      </button>
                      <button type="button" className={buttonClass("ghost")} onClick={() => { setRenaming(null); setSetError(null); }}>
                        Cancel
                      </button>
                    </form>
                  ) : confirmDelete === s.id ? (
                    <>
                      <span className="min-w-0 flex-1 text-sm">Delete &ldquo;{s.name}&rdquo;? This can&apos;t be undone.</span>
                      <button type="button" disabled={busy} className={buttonClass("danger")} onClick={() => void deleteSet(s)}>
                        Delete
                      </button>
                      <button type="button" className={buttonClass("ghost")} onClick={() => setConfirmDelete(null)}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">{s.name}</span>
                        <span className="truncate text-xs text-muted">{list(s.tags)}</span>
                      </span>
                      <button type="button" aria-label={`Rename ${s.name}`} className={buttonClass("ghost")} onClick={() => { setRenaming({ id: s.id, name: s.name }); setConfirmDelete(null); setSetError(null); }}>
                        <Pencil size={16} aria-hidden />
                        Rename
                      </button>
                      <button type="button" aria-label={`Delete ${s.name}`} className={buttonClass("ghost", "text-err")} onClick={() => { setConfirmDelete(s.id); setRenaming(null); setSetError(null); }}>
                        <Trash2 size={16} aria-hidden />
                        Delete
                      </button>
                    </>
                  )}
                </li>
              ))}
              {setError && saving === null ? (
                <li id={ids.setError} className="px-3 py-2 text-[13px] text-err">
                  {setError}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

