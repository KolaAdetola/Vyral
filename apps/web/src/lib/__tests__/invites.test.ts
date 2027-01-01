/**
 * Invite-only sign-up for Google (the email path is in password-auth.test.ts), the claim inside the
 * create-user transaction, the INVITE_ONLY flag, the Turnstile driver and the admin check.
 */
import { describe, expect, it, vi } from "vitest";
import { adminEmails, isAdminEmail } from "../admin";
import { claimInvite, googleSignInGate, inviteCodeHash, inviteOnly, newInviteCode, type GoogleGateDeps } from "../invites";
import { provisionUser } from "../provision";
import { cloudflareVerifier, getTurnstileVerifier, TURNSTILE_ACTION } from "../turnstile";

vi.mock("@vywal/db", () => ({ prisma: {} }));
vi.mock("../auth", () => ({ auth: async () => null }));

/* eslint-disable @typescript-eslint/no-explicit-any -- hand-rolled Prisma stand-ins; only the shape the code uses matters */

interface InviteRow {
  id: string;
  email: string | null;
  codeHash: string;
  createdAt: Date;
  usedAt: Date | null;
  usedByUserId: string | null;
  revokedAt: Date | null;
}

const matches = (i: InviteRow, where: any) =>
  Object.entries(where).every(([k, v]) => (i as any)[k] === v || (v === null && (i as any)[k] === null));

function fakeTx() {
  const invites: InviteRow[] = [];
  const waitlist: { email: string }[] = [];
  const tx = {
    invite: {
      updateMany: async ({ where, data }: any) => {
        const hit = invites.filter((i) => matches(i, where));
        for (const i of hit) Object.assign(i, data);
        return { count: hit.length };
      },
      findFirst: async ({ where }: any) => invites.filter((i) => matches(i, where)).sort((a, b) => +a.createdAt - +b.createdAt)[0] ?? null,
    },
    waitlistEntry: {
      deleteMany: async ({ where }: any) => {
        const before = waitlist.length;
        waitlist.splice(0, waitlist.length, ...waitlist.filter((w) => w.email !== where.email));
        return { count: before - waitlist.length };
      },
    },
  };
  const add = (over: Partial<InviteRow>) => {
    const row: InviteRow = { id: `i${invites.length + 1}`, email: null, codeHash: newInviteCode().codeHash, createdAt: new Date(invites.length), usedAt: null, usedByUserId: null, revokedAt: null, ...over };
    invites.push(row);
    return row;
  };
  return { tx: tx as any, invites, waitlist, add };
}

const NOW = new Date("2027-01-01T12:00:00Z");

describe("INVITE_ONLY", () => {
  it("is on in production unless turned off, and off elsewhere unless turned on", () => {
    expect(inviteOnly({ NODE_ENV: "production" })).toBe(true);
    expect(inviteOnly({ NODE_ENV: "production", INVITE_ONLY: "false" })).toBe(false);
    expect(inviteOnly({ NODE_ENV: "development" })).toBe(false);
    expect(inviteOnly({ NODE_ENV: "development", INVITE_ONLY: "TRUE" })).toBe(true);
  });
});

describe("Google sign-in while invite-only", () => {
  function gate(over: Partial<GoogleGateDeps> = {}): GoogleGateDeps {
    return { required: () => true, userExists: async () => false, allows: async () => false, ...over };
  }

  it("blocks a new Google user with no invite and sends them to the invite-only notice", async () => {
    expect(await googleSignInGate(gate(), "new@gmail.com", undefined)).toBe("/login?mode=signup&error=InviteOnly");
  });

  it("lets an existing user in, invite or not", async () => {
    expect(await googleSignInGate(gate({ userExists: async (e) => e === "ada@gmail.com" }), "Ada@Gmail.com", undefined)).toBe(true);
  });

  it("lets an invited email, or the holder of a code, create an account", async () => {
    const { code, codeHash } = newInviteCode();
    const allows = async (email: string, c: unknown) => email === "invited@gmail.com" || inviteCodeHash(c) === codeHash;
    expect(await googleSignInGate(gate({ allows }), "INVITED@gmail.com", undefined)).toBe(true);
    expect(await googleSignInGate(gate({ allows }), "friend@gmail.com", code)).toBe(true);
    expect(await googleSignInGate(gate({ allows }), "friend@gmail.com", "made-up")).toBe("/login?mode=signup&error=InviteOnly");
  });

  it("does nothing when invite-only is off", async () => {
    expect(await googleSignInGate(gate({ required: () => false }), "new@gmail.com", undefined)).toBe(true);
  });
});

describe("claimInvite (inside the create-user transaction)", () => {
  it("uses the code first, once", async () => {
    const t = fakeTx();
    const { code, codeHash } = newInviteCode();
    t.add({ codeHash });
    expect(await claimInvite(t.tx, { email: "a@x.ng", code, userId: "u1", now: NOW })).toBe(true);
    expect(t.invites[0]).toMatchObject({ usedAt: NOW, usedByUserId: "u1" });
    expect(await claimInvite(t.tx, { email: "b@x.ng", code, userId: "u2", now: NOW })).toBe(false);
  });

  it("falls back to an open invite for the email, and never a revoked one", async () => {
    const t = fakeTx();
    t.add({ email: "ada@x.ng", revokedAt: NOW });
    expect(await claimInvite(t.tx, { email: "ADA@x.ng", code: undefined, userId: "u1", now: NOW })).toBe(false);
    t.add({ email: "ada@x.ng" });
    expect(await claimInvite(t.tx, { email: "ADA@x.ng", code: undefined, userId: "u1", now: NOW })).toBe(true);
    expect(t.invites[1]!.usedByUserId).toBe("u1");
  });

  it("removes the person's waitlist entry once they've signed up (the privacy promise)", async () => {
    const t = fakeTx();
    t.waitlist.push({ email: "ada@x.ng" }, { email: "other@x.ng" });
    t.add({ email: "ada@x.ng" });
    await claimInvite(t.tx, { email: "ada@x.ng", code: undefined, userId: "u1", now: NOW });
    expect(t.waitlist).toEqual([{ email: "other@x.ng" }]);
  });
});

describe("provisionUser with an invite claim (first Google sign-in)", () => {
  function fakeDb() {
    const users: { id: string; email: string; emailVerified?: Date | null }[] = [];
    const tx = {
      user: {
        findUnique: async ({ where }: any) => users.find((u) => u.email === where.email) ?? null,
        create: async ({ data }: any) => {
          const u = { id: `u${users.length + 1}`, ...data };
          users.push(u);
          return u;
        },
        update: async ({ where }: any) => users.find((u) => u.id === where.id)!,
      },
      authAccount: { upsert: async () => ({}) },
    };
    // A failed transaction rolls back: drop anything it created.
    const db = {
      $transaction: async (fn: (t: typeof tx) => unknown) => {
        const before = users.length;
        try {
          return await fn(tx);
        } catch (e) {
          users.splice(before);
          throw e;
        }
      },
    } as any;
    return { db, users };
  }
  const identity = { provider: "google", providerAccountId: "g-1", email: "new@gmail.com", name: "New" };

  it("creates no account when the invite was used up meanwhile", async () => {
    const { db, users } = fakeDb();
    await expect(provisionUser(db, identity, NOW, { claimInvite: async () => false })).rejects.toThrow("An invite is required");
    expect(users).toHaveLength(0);
  });

  it("claims for a new user, and never for an existing one", async () => {
    const { db, users } = fakeDb();
    const claim = vi.fn(async () => true);
    await provisionUser(db, identity, NOW, { claimInvite: claim });
    expect(claim).toHaveBeenCalledTimes(1);
    expect(users).toHaveLength(1);
    await provisionUser(db, identity, NOW, { claimInvite: claim });
    expect(claim).toHaveBeenCalledTimes(1);
  });
});

describe("Turnstile", () => {
  const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("passes only a token Cloudflare confirms for the waitlist action", async () => {
    const ok = reply({ success: true, action: TURNSTILE_ACTION });
    expect(await cloudflareVerifier("secret", ok as any).verify("tok", "203.0.113.7")).toBe("pass");
    const body = (ok.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({ secret: "secret", response: "tok", remoteip: "203.0.113.7" });

    expect(await cloudflareVerifier("secret", reply({ success: false }) as any).verify("tok", "ip")).toBe("fail");
    expect(await cloudflareVerifier("secret", reply({ success: true, action: "login" }) as any).verify("tok", "ip")).toBe("fail");
  });

  it("fails an empty token without calling Cloudflare", async () => {
    const f = reply({ success: true });
    expect(await cloudflareVerifier("secret", f as any).verify("", "ip")).toBe("fail");
    expect(f).not.toHaveBeenCalled();
  });

  it("reports Cloudflare being down as an error, not as a bot", async () => {
    expect(await cloudflareVerifier("secret", reply({}, 503) as any).verify("tok", "ip")).toBe("error");
    const throws = vi.fn(async () => Promise.reject(new Error("timeout")));
    expect(await cloudflareVerifier("secret", throws as any).verify("tok", "ip")).toBe("error");
  });

  it("skips the check in development without a key, and refuses to run in production without one", () => {
    expect(getTurnstileVerifier({ NODE_ENV: "development" }).name).toBe("skip");
    expect(getTurnstileVerifier({ NODE_ENV: "production", TURNSTILE_SECRET_KEY: "s" }).name).toBe("cloudflare");
    expect(() => getTurnstileVerifier({ NODE_ENV: "production" })).toThrow("TURNSTILE_SECRET_KEY");
  });
});

describe("ADMIN_EMAILS", () => {
  const env = { ADMIN_EMAILS: " Kola@Example.com, femi@example.com ,,not-an-email" };

  it("matches listed emails in any case, and nothing else", () => {
    expect([...adminEmails(env)]).toEqual(["kola@example.com", "femi@example.com"]);
    expect(isAdminEmail("KOLA@example.com", env)).toBe(true);
    expect(isAdminEmail("someone@example.com", env)).toBe(false);
    expect(isAdminEmail(null, env)).toBe(false);
    expect(isAdminEmail("kola@example.com", {})).toBe(false);
  });
});
