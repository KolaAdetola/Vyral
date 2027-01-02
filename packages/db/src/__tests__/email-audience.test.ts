/**
 * Who a campaign may reach. The fake database ignores every `where` and returns all its rows, as a
 * broken query would, so these tests prove the resolver's own checks keep out unsubscribed
 * waitlist entries, users who didn't opt in, bounced or complained addresses, and strangers.
 */
import { describe, expect, it } from "vitest";
import { recheckRecipient, resolveAudience, type AudienceDb } from "../email-audience";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in */

const d = (iso: string) => new Date(iso);
const hash = (email: string) => `h:${email.trim().toLowerCase()}`;
const adminEmails = new Set(["kola@example.com"]);
const opts = { hash, adminEmails };

const WAITLIST = [
  { id: "w1", email: "ada@example.com", invitedAt: null, unsubscribedAt: null },
  { id: "w2", email: "bayo@example.com", invitedAt: d("2027-01-01T00:00:00Z"), unsubscribedAt: null },
  { id: "w3", email: "chi@example.com", invitedAt: null, unsubscribedAt: d("2027-01-02T00:00:00Z") },
  { id: "w4", email: "bounced@example.com", invitedAt: null, unsubscribedAt: null },
  { id: "w5", email: "ADA@example.com", invitedAt: null, unsubscribedAt: null }, // the same person twice
];
const USERS = [
  { id: "u1", email: "dayo@example.com", productUpdates: true },
  { id: "u2", email: "emeka@example.com", productUpdates: false },
  { id: "u3", email: "kola@example.com", productUpdates: false }, // an admin who didn't opt in
  { id: "u4", email: "complained@example.com", productUpdates: true },
];
const SENDS = [
  { emailHash: hash("bounced@example.com"), status: "BOUNCED" },
  { emailHash: hash("complained@example.com"), status: "COMPLAINED" },
  { emailHash: hash("emeka@example.com"), status: "SENT" }, // a normal earlier send doesn't suppress
];

/** Answers every query with everything, ignoring the filter; findUnique matches on id or email only. */
function carelessDb(over: Partial<{ waitlist: any[]; users: any[]; sends: any[] }> = {}): AudienceDb {
  const waitlist = over.waitlist ?? WAITLIST;
  const users = over.users ?? USERS;
  const sends = over.sends ?? SENDS;
  const unique =
    (rows: any[]) =>
    async ({ where }: any) =>
      rows.find((r) => (where.id ? r.id === where.id : r.email.toLowerCase() === where.email)) ?? null;
  return {
    waitlistEntry: { findMany: async () => waitlist, findUnique: unique(waitlist) },
    user: { findMany: async () => users, findUnique: unique(users) },
    emailSend: {
      findMany: async () => sends,
      findFirst: async ({ where }: any) => sends.find((s) => s.emailHash === where.emailHash && where.status.in.includes(s.status)) ?? null,
    },
  } as unknown as AudienceDb;
}

const emails = async (audience: Parameters<typeof resolveAudience>[1], extra: object = {}) => {
  const r = await resolveAudience(carelessDb(), audience, { ...opts, ...extra });
  if (!r.ok) throw new Error(r.error);
  return r.recipients.map((x) => x.email);
};

describe("resolveAudience", () => {
  it("waitlist, not invited: leaves out the invited, the unsubscribed, the bounced and duplicates", async () => {
    expect(await emails("WAITLIST_NOT_INVITED")).toEqual(["ada@example.com"]);
  });

  it("waitlist, everyone: includes the invited but never the unsubscribed or bounced", async () => {
    expect(await emails("WAITLIST_ALL")).toEqual(["ada@example.com", "bayo@example.com"]);
  });

  it("product updates: only users who opted in, minus complaints; admins aren't added", async () => {
    expect(await emails("PRODUCT_UPDATES")).toEqual(["dayo@example.com"]);
  });

  it("selected waitlist rows: only the ids asked for, and never an unsubscribed one", async () => {
    expect(await emails("SELECTED_WAITLIST", { selectedIds: ["w2", "w3", "w2"] })).toEqual(["bayo@example.com"]);
    expect(await resolveAudience(carelessDb(), "SELECTED_WAITLIST", { ...opts, selectedIds: [] })).toEqual({
      ok: false,
      error: "missing_selection",
    });
  });

  it("counts people once, by their address's hash", async () => {
    const r = await resolveAudience(carelessDb(), "WAITLIST_NOT_INVITED", opts);
    expect(r.ok && r.recipients).toEqual([
      { kind: "WAITLIST", id: "w1", email: "ada@example.com", emailHash: hash("ada@example.com"), isAdmin: false },
    ]);
  });

  describe("a single address", () => {
    it("is allowed for a waitlist member, an opted-in user and an admin", async () => {
      expect(await emails("SINGLE", { singleEmail: " ADA@example.com " })).toEqual(["ada@example.com"]);
      expect(await emails("SINGLE", { singleEmail: "dayo@example.com" })).toEqual(["dayo@example.com"]);
      const admin = await resolveAudience(carelessDb(), "SINGLE", { ...opts, singleEmail: "kola@example.com" });
      expect(admin.ok && admin.recipients[0]).toMatchObject({ kind: "USER", id: "u3", isAdmin: true });
    });

    it("refuses strangers, users who didn't opt in, and unsubscribed waitlist members", async () => {
      for (const singleEmail of ["stranger@example.com", "emeka@example.com", "chi@example.com"]) {
        expect(await resolveAudience(carelessDb(), "SINGLE", { ...opts, singleEmail }), singleEmail).toEqual({
          ok: false,
          error: "not_allowed",
        });
      }
      expect(await resolveAudience(carelessDb(), "SINGLE", opts)).toEqual({ ok: false, error: "missing_address" });
    });

    it("returns nobody for an allowed address that bounced before", async () => {
      expect(await emails("SINGLE", { singleEmail: "bounced@example.com" })).toEqual([]);
    });
  });
});

describe("recheckRecipient, just before each send", () => {
  const check = (db: AudienceDb, r: { kind: "WAITLIST" | "USER"; id: string; email: string }, single = false) =>
    recheckRecipient(db, { kind: r.kind, id: r.id, emailHash: hash(r.email) }, { ...opts, single });

  it("returns the current address while the person is still on the list", async () => {
    expect(await check(carelessDb(), { kind: "WAITLIST", id: "w1", email: "ada@example.com" })).toBe("ada@example.com");
    expect(await check(carelessDb(), { kind: "USER", id: "u1", email: "dayo@example.com" })).toBe("dayo@example.com");
  });

  it("skips someone who unsubscribed or opted out after the campaign was made", async () => {
    const later = carelessDb({
      waitlist: WAITLIST.map((w) => (w.id === "w1" ? { ...w, unsubscribedAt: d("2027-01-03T00:00:00Z") } : w)),
      users: USERS.map((u) => (u.id === "u1" ? { ...u, productUpdates: false } : u)),
    });
    expect(await check(later, { kind: "WAITLIST", id: "w1", email: "ada@example.com" })).toBeNull();
    expect(await check(later, { kind: "USER", id: "u1", email: "dayo@example.com" })).toBeNull();
  });

  it("skips a deleted account, a changed address and a suppressed address", async () => {
    expect(await check(carelessDb({ users: [] }), { kind: "USER", id: "u1", email: "dayo@example.com" })).toBeNull();
    expect(await check(carelessDb(), { kind: "USER", id: "u1", email: "old-address@example.com" })).toBeNull();
    const bouncedSince = carelessDb({ sends: [...SENDS, { emailHash: hash("ada@example.com"), status: "BOUNCED" }] });
    expect(await check(bouncedSince, { kind: "WAITLIST", id: "w1", email: "ada@example.com" })).toBeNull();
  });

  it("lets an admin reached by a single email through, but only for a single email", async () => {
    expect(await check(carelessDb(), { kind: "USER", id: "u3", email: "kola@example.com" }, true)).toBe("kola@example.com");
    expect(await check(carelessDb(), { kind: "USER", id: "u3", email: "kola@example.com" }, false)).toBeNull();
  });
});
