/**
 * The waitlist against an in-memory store, limiter, bot check and outbox: joining, duplicates, bad
 * input, Turnstile failures, rate limits, unsubscribe links, admin invites and the CSV export.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "../email";
import { AUTH_LIMITS, type RateLimitStore } from "../rate-limit";
import type { TurnstileOutcome } from "../turnstile";
import {
  csvCell,
  inviteFromWaitlist,
  joinWaitlist,
  unsubscribe,
  unsubscribeLink,
  unsubscribeLinkIsValid,
  WAITLIST_RETENTION_MS,
  waitlistCsv,
  type WaitlistDeps,
  type WaitlistRow,
  type WaitlistStore,
} from "../waitlist";

vi.mock("@vywal/db", () => ({ prisma: {} }));

const IP = "203.0.113.7";
const T0 = new Date("2027-01-01T12:00:00Z");
const SECRET = "test-unsubscribe-secret";
const TOKEN = "turnstile-token";

interface InviteRow {
  entryId: string;
  email: string;
  codeHash: string;
  revoked: boolean;
}

function memoryStore() {
  const rows: WaitlistRow[] = [];
  const invites: InviteRow[] = [];
  const store: WaitlistStore = {
    async addIfNew(data) {
      if (rows.some((r) => r.email === data.email)) return null;
      const row = { id: `w${rows.length + 1}`, createdAt: data.consentAt, invitedAt: null, unsubscribedAt: null, ...data };
      rows.push(row);
      return { id: row.id };
    },
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    async markUnsubscribed(id, now) {
      const r = rows.find((x) => x.id === id);
      if (r && !r.unsubscribedAt) r.unsubscribedAt = now;
    },
    async remove(id) {
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      invites.splice(0, invites.length, ...invites.filter((i) => i.entryId !== id));
    },
    async recordInvite(id, { email, codeHash }, now) {
      for (const i of invites) if (i.entryId === id) i.revoked = true;
      invites.push({ entryId: id, email, codeHash, revoked: false });
      rows.find((r) => r.id === id)!.invitedAt = now;
    },
    async undoInvite(id, codeHash, previous) {
      invites.splice(invites.findIndex((i) => i.codeHash === codeHash), 1);
      rows.find((r) => r.id === id)!.invitedAt = previous;
    },
    async purgeOlderThan(cutoff) {
      const before = rows.length;
      rows.splice(0, rows.length, ...rows.filter((r) => r.createdAt >= cutoff));
      return before - rows.length;
    },
  };
  return { store, rows, invites };
}

function memoryLimiter(): RateLimitStore {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    async hit(key, windowMs, now) {
      const r = hits.get(key);
      if (!r || now.getTime() - r.start >= windowMs) {
        hits.set(key, { start: now.getTime(), count: 1 });
        return 1;
      }
      return ++r.count;
    },
  };
}

let clock: Date;
let outbox: EmailMessage[];
let db: ReturnType<typeof memoryStore>;
let bot: TurnstileOutcome;
let checkedTokens: string[];
let deps: WaitlistDeps;

beforeEach(() => {
  clock = T0;
  outbox = [];
  db = memoryStore();
  bot = "pass";
  checkedTokens = [];
  deps = {
    store: db.store,
    limiter: memoryLimiter(),
    turnstile: () => ({
      name: "cloudflare",
      verify: async (token) => {
        checkedTokens.push(token);
        return bot;
      },
    }),
    email: () => ({ name: "mock", send: async (m) => void outbox.push(m) }),
    baseUrl: () => "https://vywal.test",
    secret: () => SECRET,
    now: () => clock,
    defer: (work) => work(),
  };
});

const join = (input: Record<string, unknown>, ip = IP) => joinWaitlist(deps, input, TOKEN, ip);

describe("joining the waitlist", () => {
  it("stores the lowercased email, the optional answers and when they agreed, then confirms by email", async () => {
    const r = await join({ email: "  Ada@Example.COM ", role: "manager", platforms: ["tiktok", "youtube", "tiktok"] });
    expect(r).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.rows).toEqual([
      expect.objectContaining({
        email: "ada@example.com",
        role: "MANAGER",
        platforms: ["tiktok", "youtube"],
        consentAt: T0,
        source: "landing",
        invitedAt: null,
        unsubscribedAt: null,
      }),
    ]);
    expect(checkedTokens).toEqual([TOKEN]);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: "ada@example.com", subject: "You're on the Vywal waitlist" });
    // Every waitlist email can be unsubscribed from, in the body and with one click.
    expect(outbox[0]!.html).toContain("/unsubscribe?id=w1&amp;t=");
    expect(outbox[0]!.text).toContain("Unsubscribe: https://vywal.test/unsubscribe?id=w1&t=");
    expect(outbox[0]!.headers).toMatchObject({
      "List-Unsubscribe": expect.stringMatching(/^<https:\/\/vywal\.test\/api\/unsubscribe\?id=w1&t=[\w-]+>$/),
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("role and platforms are optional", async () => {
    expect(await join({ email: "ada@example.com", role: "" })).toMatchObject({ ok: true });
    expect(db.rows[0]).toMatchObject({ role: null, platforms: [] });
  });

  it("a duplicate email gets the same answer, changes nothing and sends nothing", async () => {
    await join({ email: "ada@example.com", role: "creator" });
    outbox = [];
    const again = await join({ email: "ADA@example.com", role: "agency", platforms: ["instagram"] });
    expect(again).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ role: "CREATOR", platforms: [] });
    expect(outbox).toHaveLength(0);
  });

  it("an email that unsubscribed stays unsubscribed when someone types it in again", async () => {
    await join({ email: "ada@example.com" });
    db.rows[0]!.unsubscribedAt = T0;
    outbox = [];
    expect(await join({ email: "ada@example.com" })).toMatchObject({ ok: true });
    expect(db.rows[0]!.unsubscribedAt).toEqual(T0);
    expect(outbox).toHaveLength(0);
  });

  it("rejects a bad email, and unknown roles or platforms, inline, before the bot check", async () => {
    const r = await join({ email: "ada@gmail", role: "boss", platforms: ["myspace"] });
    expect(r).toMatchObject({ ok: false, error: "invalid_input" });
    if (!r.ok && r.error === "invalid_input") {
      expect(r.fieldErrors.email).toBe("Enter a valid email address, like name@example.com.");
      expect(Object.keys(r.fieldErrors).sort()).toEqual(["email", "platforms", "role"]);
    }
    expect(await join({ email: "" })).toMatchObject({ ok: false, error: "invalid_input" });
    expect(checkedTokens).toEqual([]);
    expect(db.rows).toHaveLength(0);
  });

  it("stores nothing when the bot check fails", async () => {
    bot = "fail";
    expect(await join({ email: "ada@example.com" })).toEqual({ ok: false, error: "bot_check" });
    expect(db.rows).toHaveLength(0);
    expect(outbox).toHaveLength(0);
  });

  it("says try again later when Cloudflare can't be reached", async () => {
    bot = "error";
    expect(await join({ email: "ada@example.com" })).toEqual({ ok: false, error: "unavailable" });
    expect(db.rows).toHaveLength(0);
  });

  it("limits tries per email and per IP", async () => {
    const perEmail = AUTH_LIMITS.waitlist.email.max;
    for (let i = 0; i < perEmail; i++) expect(await join({ email: "ada@example.com" })).toMatchObject({ ok: true });
    expect(await join({ email: "ada@example.com" })).toEqual({ ok: false, error: "rate_limited" });

    const perIp = AUTH_LIMITS.waitlist.ip.max;
    for (let i = 0; i < perIp - perEmail - 1; i++) expect(await join({ email: `p${i}@example.com` })).toMatchObject({ ok: true });
    expect(await join({ email: "last@example.com" })).toEqual({ ok: false, error: "rate_limited" });
    // Another IP is a fresh start; an hour later the first one is too.
    expect(await join({ email: "other@example.com" }, "198.51.100.1")).toMatchObject({ ok: true });
    clock = new Date(T0.getTime() + AUTH_LIMITS.waitlist.ip.windowMs);
    expect(await join({ email: "later@example.com" })).toMatchObject({ ok: true });
  });

  it("deletes entries older than 12 months", async () => {
    await join({ email: "old@example.com" });
    clock = new Date(T0.getTime() + WAITLIST_RETENTION_MS + 1);
    await join({ email: "new@example.com" });
    expect(db.rows.map((r) => r.email)).toEqual(["new@example.com"]);
  });
});

describe("unsubscribe", () => {
  beforeEach(async () => {
    await join({ email: "ada@example.com" });
  });
  const sig = () => new URL(unsubscribeLink("https://vywal.test", SECRET, "w1")).searchParams.get("t")!;

  it("the signed link unsubscribes, once, and keeps the first date", async () => {
    expect(await unsubscribe(deps, "w1", sig())).toEqual({ ok: true });
    expect(db.rows[0]!.unsubscribedAt).toEqual(T0);
    clock = new Date(T0.getTime() + 60_000);
    expect(await unsubscribe(deps, "w1", sig())).toEqual({ ok: true });
    expect(db.rows[0]!.unsubscribedAt).toEqual(T0);
  });

  it("can delete the entry and its open invites altogether", async () => {
    await inviteFromWaitlist(deps, "w1");
    expect(await unsubscribe(deps, "w1", sig(), { remove: true })).toEqual({ ok: true });
    expect(db.rows).toHaveLength(0);
    expect(db.invites).toHaveLength(0);
  });

  it("refuses a link that was changed or signed for another entry", async () => {
    expect(await unsubscribe(deps, "w1", `${sig().slice(0, -1)}A`)).toEqual({ ok: false, error: "invalid_link" });
    expect(await unsubscribe(deps, "w2", sig())).toEqual({ ok: false, error: "invalid_link" });
    expect(await unsubscribe(deps, "w1", undefined)).toEqual({ ok: false, error: "invalid_link" });
    expect(unsubscribeLinkIsValid({ secret: () => "another-secret" }, "w1", sig())).toBe(false);
    expect(db.rows[0]!.unsubscribedAt).toBeNull();
  });

  it("an unsubscribed entry can't be invited by email", async () => {
    await unsubscribe(deps, "w1", sig());
    outbox = [];
    expect(await inviteFromWaitlist(deps, "w1")).toEqual({ ok: false, error: "unsubscribed" });
    expect(outbox).toHaveLength(0);
    expect(db.invites).toHaveLength(0);
  });
});

describe("inviting from the waitlist", () => {
  beforeEach(async () => {
    await join({ email: "ada@example.com" });
    outbox = [];
  });

  it("stores only the code's hash, marks the entry invited and emails a sign-up link with unsubscribe", async () => {
    expect(await inviteFromWaitlist(deps, "w1")).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.rows[0]!.invitedAt).toEqual(T0);
    expect(outbox).toHaveLength(1);
    const m = outbox[0]!;
    expect(m.subject).toBe("Your Vywal invite is ready");
    expect(m.link).toMatch(/^https:\/\/vywal\.test\/login\?mode=signup&invite=[\w-]{43}$/);
    const code = new URL(m.link).searchParams.get("invite")!;
    expect(db.invites[0]!.codeHash).not.toBe(code);
    expect(m.text).toContain("Unsubscribe: https://vywal.test/unsubscribe?id=w1");
    expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("resending revokes the earlier code", async () => {
    await inviteFromWaitlist(deps, "w1");
    await inviteFromWaitlist(deps, "w1");
    expect(db.invites.map((i) => i.revoked)).toEqual([true, false]);
  });

  it("undoes everything when the email can't be sent", async () => {
    deps.email = () => ({ name: "mock", send: async () => Promise.reject(new Error("down")) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await inviteFromWaitlist(deps, "w1")).toEqual({ ok: false, error: "email_failed" });
    expect(db.rows[0]!.invitedAt).toBeNull();
    expect(db.invites).toHaveLength(0);
  });

  it("an entry that's gone is reported, not invited", async () => {
    expect(await inviteFromWaitlist(deps, "nope")).toEqual({ ok: false, error: "not_found" });
  });
});

describe("CSV export", () => {
  const row = (over: Partial<WaitlistRow>): WaitlistRow => ({
    id: "w1",
    email: "ada@example.com",
    role: "CREATOR",
    platforms: ["youtube", "tiktok"],
    source: "landing",
    consentAt: T0,
    createdAt: T0,
    invitedAt: null,
    unsubscribedAt: null,
    ...over,
  });

  it("writes a header and one quoted line per entry, with a status", () => {
    const csv = waitlistCsv([row({}), row({ id: "w2", email: "b@x.ng", role: null, platforms: [], invitedAt: T0 })]);
    expect(csv.split("\r\n")).toEqual([
      '"email","role","platforms","source","status","joined_at","consent_at","invited_at","unsubscribed_at"',
      '"ada@example.com","creator","youtube tiktok","landing","waiting","2027-01-01T12:00:00.000Z","2027-01-01T12:00:00.000Z","",""',
      '"b@x.ng","","","landing","invited","2027-01-01T12:00:00.000Z","2027-01-01T12:00:00.000Z","2027-01-01T12:00:00.000Z",""',
      "",
    ]);
  });

  it("neutralises cells a spreadsheet would run as a formula, and doubles quotes", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe(`"'+1"`);
    expect(csvCell("-1")).toBe(`"'-1"`);
    expect(csvCell("@sum")).toBe(`"'@sum"`);
    expect(csvCell("plain")).toBe(`"plain"`);
    expect(csvCell(null)).toBe(`""`);
  });
});
