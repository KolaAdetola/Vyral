import { describe, expect, it } from "vitest";
import { createResumeStore, fingerprint, RESUME_KEY, RESUME_MAX_AGE_MS } from "../upload-resume";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

const file = { name: "clip.mp4", size: 150_000_000, lastModified: 1_700_000_000_000, type: "video/mp4" };

describe("upload resume records", () => {
  it("finds the same file again by name, size, date and type", () => {
    const kv = memory();
    const store = createResumeStore(kv, () => 1000);
    store.save({ fingerprint: fingerprint(file), videoId: "vid_1", name: file.name, sizeBytes: file.size, pct: 0 });
    store.setPct(fingerprint(file), 64);
    expect(store.find(fingerprint({ ...file }))).toMatchObject({ videoId: "vid_1", pct: 64 });
  });

  it("doesn't match a different size or date", () => {
    const store = createResumeStore(memory(), () => 1000);
    store.save({ fingerprint: fingerprint(file), videoId: "vid_1", name: file.name, sizeBytes: file.size, pct: 10 });
    expect(store.find(fingerprint({ ...file, size: file.size + 1 }))).toBeNull();
    expect(store.find(fingerprint({ ...file, lastModified: file.lastModified + 1 }))).toBeNull();
  });

  it("saving the same file again replaces the old record; remove forgets it", () => {
    const store = createResumeStore(memory(), () => 1000);
    store.save({ fingerprint: fingerprint(file), videoId: "vid_1", name: file.name, sizeBytes: file.size, pct: 10 });
    store.save({ fingerprint: fingerprint(file), videoId: "vid_2", name: file.name, sizeBytes: file.size, pct: 0 });
    expect(store.list()).toHaveLength(1);
    expect(store.find(fingerprint(file))?.videoId).toBe("vid_2");
    store.remove(fingerprint(file));
    expect(store.list()).toEqual([]);
  });

  it("drops records older than 6 days", () => {
    let now = 0;
    const kv = memory();
    const store = createResumeStore(kv, () => now);
    store.save({ fingerprint: fingerprint(file), videoId: "vid_1", name: file.name, sizeBytes: file.size, pct: 10 });
    now = RESUME_MAX_AGE_MS + 1;
    expect(store.list()).toEqual([]);
    expect(JSON.parse(kv.m.get(RESUME_KEY)!)).toEqual([]);
  });

  it("never throws when storage is missing, broken or full", () => {
    const none = createResumeStore(null);
    expect(none.list()).toEqual([]);
    none.save({ fingerprint: "x", videoId: "v", name: "n", sizeBytes: 1, pct: 0 });

    const garbage = memory();
    garbage.m.set(RESUME_KEY, "{not json");
    expect(createResumeStore(garbage).list()).toEqual([]);

    const full = { getItem: () => "[]", setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(() => createResumeStore(full).save({ fingerprint: "x", videoId: "v", name: "n", sizeBytes: 1, pct: 0 })).not.toThrow();
  });
});
