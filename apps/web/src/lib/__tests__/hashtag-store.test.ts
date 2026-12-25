/**
 * The hashtag store against an in-memory database that runs every query through the real
 * scopeToWorkspace (the rule inside workspaceDb), so workspace isolation is checked without Postgres.
 * The same cases run on a real database in packages/db's isolation test when TEST_DATABASE_URL is set.
 */
import { describe, expect, it } from "vitest";
import { scopeToWorkspace } from "@vywal/db";
import { HASHTAG_SETS_MAX, RECENT_HASHTAGS_MAX } from "@vywal/shared";
import { createHashtagSet, deleteHashtagSet, loadHashtags, recordRecentHashtags, renameHashtagSet, type HashtagDb } from "../hashtag-store";

type Row = Record<string, unknown> & { id: string; workspaceId: string };
type Where = Record<string, unknown>;

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === "workspaceId_tagKey") return Object.entries(v as Where).every(([kk, vv]) => row[kk] === vv);
    if (v && typeof v === "object" && "in" in (v as object)) return (v as { in: unknown[] }).in.includes(row[k]);
    return row[k] === v;
  });
}

function fakeDb() {
  const tables: Record<string, Row[]> = { HashtagSet: [], RecentHashtag: [] };
  let seq = 0;
  const unique: Record<string, string[]> = { HashtagSet: ["workspaceId", "name"], RecentHashtag: ["workspaceId", "tagKey"] };
  const clash = (model: string, row: Row, skip?: Row) =>
    tables[model].some((r) => r !== skip && unique[model].every((k) => r[k] === row[k]));
  const p2002 = () => Object.assign(new Error("Unique constraint"), { code: "P2002" });
  const order = (rows: Row[], orderBy?: Record<string, "asc" | "desc">) => {
    if (!orderBy) return rows;
    const [[k, dir]] = Object.entries(orderBy);
    return [...rows].sort((a, b) => ((a[k] as number) > (b[k] as number) ? 1 : -1) * (dir === "asc" ? 1 : -1));
  };
  const pick = (row: Row, select?: Record<string, boolean>) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : { ...row });

  function model(name: string, workspaceId: string) {
    const scoped = <T,>(op: string, args: unknown) => scopeToWorkspace(name, op, args, workspaceId) as T;
    const rows = () => tables[name];
    return {
      async findMany(args?: object) {
        const a = scoped("findMany", args) as { where?: Where; orderBy?: Record<string, "asc" | "desc">; take?: number; skip?: number; select?: Record<string, boolean> };
        const out = order(rows().filter((r) => matches(r, a.where)), a.orderBy).slice(a.skip ?? 0);
        return out.slice(0, a.take ?? out.length).map((r) => pick(r, a.select));
      },
      async findFirst(args?: object) {
        return (await this.findMany(args))[0] ?? null;
      },
      async count(args?: object) {
        const a = scoped<{ where?: Where }>("count", args);
        return rows().filter((r) => matches(r, a.where)).length;
      },
      async create(args: object) {
        const a = scoped("create", args) as { data: Record<string, unknown>; select?: Record<string, boolean> };
        const row = { createdAt: seq, usedAt: new Date(), ...a.data, id: `${name}_${++seq}` } as unknown as Row;
        if (clash(name, row)) throw p2002();
        rows().push(row);
        return pick(row, a.select);
      },
      async updateMany(args: object) {
        const a = scoped("updateMany", args) as { where?: Where; data: Row };
        const hit = rows().filter((r) => matches(r, a.where));
        for (const r of hit) if (clash(name, { ...r, ...a.data } as Row, r)) throw p2002();
        for (const r of hit) Object.assign(r, a.data);
        return { count: hit.length };
      },
      async deleteMany(args?: object) {
        const a = scoped<{ where?: Where }>("deleteMany", args);
        const before = rows().length;
        tables[name] = rows().filter((r) => !matches(r, a.where));
        return { count: before - tables[name].length };
      },
      async upsert(args: object) {
        const a = scoped("upsert", args) as { where: Where; create: Record<string, unknown>; update: Record<string, unknown> };
        const found = rows().find((r) => matches(r, a.where));
        if (found) return Object.assign(found, a.update);
        const row = { ...a.create, id: `${name}_${++seq}` } as unknown as Row;
        if (clash(name, row)) throw p2002();
        rows().push(row);
        return row;
      },
    };
  }
  return {
    tables,
    as: (workspaceId: string) => ({ hashtagSet: model("HashtagSet", workspaceId), recentHashtag: model("RecentHashtag", workspaceId) }) as unknown as HashtagDb,
  };
}

describe("hashtag sets", () => {
  it("saves, renames and deletes a set in the workspace", async () => {
    const db = fakeDb().as("ws_a");
    const made = await createHashtagSet(db, "ws_a", { name: "Campus life", tags: ["campus", "unilag"] });
    expect(made).toMatchObject({ ok: true, value: { name: "Campus life", tags: ["campus", "unilag"] } });
    const id = made.ok ? made.value.id : "";
    expect(await renameHashtagSet(db, id, "Uni life")).toEqual({ ok: true, value: null });
    expect((await loadHashtags(db)).sets).toEqual([{ id, name: "Uni life", tags: ["campus", "unilag"] }]);
    expect(await deleteHashtagSet(db, id)).toEqual({ ok: true, value: null });
    expect((await loadHashtags(db)).sets).toEqual([]);
  });

  it("refuses a duplicate name and a 21st set with a clear message", async () => {
    const db = fakeDb().as("ws_a");
    await createHashtagSet(db, "ws_a", { name: "Food", tags: ["food"] });
    expect(await createHashtagSet(db, "ws_a", { name: "Food", tags: ["jollof"] })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('"Food"') });
    for (let i = 1; i < HASHTAG_SETS_MAX; i++) await createHashtagSet(db, "ws_a", { name: `Set ${i}`, tags: ["a"] });
    expect(await createHashtagSet(db, "ws_a", { name: "One too many", tags: ["a"] })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("up to 20") });
  });

  it("keeps each workspace's sets to itself: A can't see, rename or delete B's", async () => {
    const fake = fakeDb();
    const a = fake.as("ws_a");
    const b = fake.as("ws_b");
    const bSet = await createHashtagSet(b, "ws_b", { name: "Campus life", tags: ["campus"] });
    const bId = bSet.ok ? bSet.value.id : "";
    expect((await loadHashtags(a)).sets).toEqual([]);
    expect(await renameHashtagSet(a, bId, "hijacked")).toMatchObject({ ok: false, status: 404 });
    expect(await deleteHashtagSet(a, bId)).toMatchObject({ ok: false, status: 404 });
    // Passing B's workspace id doesn't help either: the scope wins.
    const sneaky = await createHashtagSet(a, "ws_b", { name: "Mine", tags: ["x"] });
    expect(fake.tables.HashtagSet.find((r) => r.id === (sneaky.ok ? sneaky.value.id : ""))?.workspaceId).toBe("ws_a");
    // The same name is fine in another workspace.
    expect(await createHashtagSet(a, "ws_a", { name: "Campus life", tags: ["campus"] })).toMatchObject({ ok: true });
    expect((await loadHashtags(b)).sets.map((s) => s.name)).toEqual(["Campus life"]);
  });
});

describe("recent hashtags", () => {
  it("keeps the newest ten, first tag of the latest post first, without duplicates", async () => {
    const db = fakeDb().as("ws_a");
    const t0 = new Date("2026-12-01T10:00:00Z");
    await recordRecentHashtags(db, "ws_a", Array.from({ length: 12 }, (_, i) => `old${i}`), t0);
    const recent = await recordRecentHashtags(db, "ws_a", ["Lagos", "OLD0"], new Date(t0.getTime() + 60_000));
    expect(recent).toHaveLength(RECENT_HASHTAGS_MAX);
    expect(recent.slice(0, 2)).toEqual(["Lagos", "OLD0"]);
    expect(recent.filter((t) => t.toLowerCase() === "old0")).toHaveLength(1);
  });

  it("never mixes workspaces", async () => {
    const fake = fakeDb();
    await recordRecentHashtags(fake.as("ws_b"), "ws_b", ["secret"]);
    expect(await recordRecentHashtags(fake.as("ws_a"), "ws_a", ["mine"])).toEqual(["mine"]);
    expect((await loadHashtags(fake.as("ws_b"))).recent).toEqual(["secret"]);
  });
});
