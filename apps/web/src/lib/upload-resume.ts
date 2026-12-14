/**
 * Remembers unfinished uploads on this device, so after a refresh the user can pick the same file
 * and only the missing parts are sent. Only a small record is kept (never the video): the file is
 * matched by name, size, last-modified time and type. The server stays the source of truth: a
 * record whose upload is gone is simply dropped.
 */

export interface PendingUpload {
  fingerprint: string;
  videoId: string;
  name: string;
  sizeBytes: number;
  /** Last known progress, for the "didn't finish (64%)" note. */
  pct: number;
  startedAt: number;
}

type KeyValue = Pick<Storage, "getItem" | "setItem">;

export const RESUME_KEY = "vywal.pendingUploads.v1";
/** R2 drops unfinished multipart uploads after 7 days; forget them a day earlier. */
export const RESUME_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;

export function fingerprint(file: { name: string; size: number; lastModified: number; type: string }): string {
  return [file.name, file.size, file.lastModified, file.type].join("|");
}

function browserStorage(): KeyValue | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // blocked (private mode, settings)
  }
}

export function createResumeStore(kv: KeyValue | null = browserStorage(), now: () => number = Date.now) {
  function read(): PendingUpload[] {
    if (!kv) return [];
    try {
      const raw = JSON.parse(kv.getItem(RESUME_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((r) => r && typeof r.fingerprint === "string" && typeof r.videoId === "string") : [];
    } catch {
      return [];
    }
  }
  function write(list: PendingUpload[]) {
    if (!kv) return;
    try {
      kv.setItem(RESUME_KEY, JSON.stringify(list));
    } catch {
      // Storage full or blocked: resume after refresh just won't be offered.
    }
  }
  function list(): PendingUpload[] {
    const all = read();
    const fresh = all.filter((r) => now() - r.startedAt < RESUME_MAX_AGE_MS);
    if (fresh.length !== all.length) write(fresh);
    return fresh;
  }
  return {
    list,
    find: (fp: string) => list().find((r) => r.fingerprint === fp) ?? null,
    save(record: Omit<PendingUpload, "startedAt"> & { startedAt?: number }) {
      const rest = list().filter((r) => r.fingerprint !== record.fingerprint);
      write([...rest, { ...record, startedAt: record.startedAt ?? now() }]);
    },
    setPct(fp: string, pct: number) {
      const all = list();
      const r = all.find((x) => x.fingerprint === fp);
      if (!r || r.pct === pct) return;
      r.pct = pct;
      write(all);
    },
    remove(fp: string) {
      const all = list();
      const rest = all.filter((r) => r.fingerprint !== fp);
      if (rest.length !== all.length) write(rest);
    },
  };
}

export type ResumeStore = ReturnType<typeof createResumeStore>;
