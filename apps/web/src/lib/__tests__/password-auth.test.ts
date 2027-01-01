/**
 * Email + password auth against an in-memory store, limiter and outbox. Covers sign-up, duplicate
 * email (Google and password), wrong password, verify and reset links (single use, expiry), and the
 * rate limits. One test runs the real argon2id hash.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "../email";
import { hashPassword, verifyPassword } from "../password";
import {
  authorizePassword,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  resetTokenIsValid,
  signUp,
  verifyEmail,
  type AuthDeps,
  type AuthStore,
  type AuthUser,
  type TokenKind,
} from "../password-auth";
import { AUTH_LIMITS, type RateLimitStore } from "../rate-limit";
import { InviteRequiredError, inviteCodeHash, newInviteCode } from "../invites";

vi.mock("@vywal/db", () => ({ prisma: {} }));

const IP = "203.0.113.7";
const T0 = new Date("2026-12-25T12:00:00Z");
const GOOD = "correct horse battery";

interface TokenRow {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

interface InviteRow {
  email: string | null;
  codeHash: string;
  usedBy: string | null;
}

/** Same open-invite rules as invites.ts: unused, matched by code first, then by email. */
const openInvite = (invites: InviteRow[], email: string, code: unknown) => {
  const hash = inviteCodeHash(code);
  return invites.find((i) => !i.usedBy && hash && i.codeHash === hash) ?? invites.find((i) => !i.usedBy && i.email === email);
};

function memoryStore() {
  const users: AuthUser[] = [];
  const invites: InviteRow[] = [];
  const tokens: Record<TokenKind, TokenRow[]> = { verify: [], reset: [] };
  const store: AuthStore = {
    findUserByEmail: async (email) => users.find((u) => u.email === email) ?? null,
    async createUser({ email, name, passwordHash }, invite) {
      if (users.some((u) => u.email === email)) throw Object.assign(new Error("unique"), { code: "P2002" });
      const u = { id: `u${users.length + 1}`, email, name, passwordHash, emailVerified: null };
      if (invite) {
        const row = openInvite(invites, email, invite.code);
        if (!row) throw new InviteRequiredError(); // nothing is created: the transaction rolls back
        row.usedBy = u.id;
      }
      users.push(u);
      return { id: u.id };
    },
    async setPassword(userId, passwordHash, now) {
      const u = users.find((x) => x.id === userId)!;
      u.passwordHash = passwordHash;
      u.emailVerified ??= now;
    },
    async markEmailVerified(userId, now) {
      const u = users.find((x) => x.id === userId)!;
      u.emailVerified ??= now;
    },
    async createToken(kind, data) {
      tokens[kind].push({ ...data, usedAt: null });
    },
    async consumeToken(kind, tokenHash, now) {
      const t = tokens[kind].find((x) => x.tokenHash === tokenHash);
      if (!t || t.usedAt || t.expiresAt <= now) return null;
      t.usedAt = now;
      return { userId: t.userId };
    },
    tokenIsValid: async (kind, tokenHash, now) =>
      tokens[kind].some((t) => t.tokenHash === tokenHash && !t.usedAt && t.expiresAt > now),
    async revokeTokens(kind, userId, now) {
      for (const t of tokens[kind]) if (t.userId === userId && !t.usedAt) t.usedAt = now;
    },
  };
  return { store, users, tokens, invites };
}

/** Same fixed-window rules as the Postgres store. */
function memoryLimiter(): RateLimitStore & { rows: Map<string, { start: number; count: number }> } {
  const rows = new Map<string, { start: number; count: number }>();
  return {
    rows,
    async hit(key, windowMs, now) {
      const r = rows.get(key);
      if (!r || now.getTime() - r.start >= windowMs) {
        rows.set(key, { start: now.getTime(), count: 1 });
        return 1;
      }
      r.count += 1;
      return r.count;
    },
  };
}

let clock: Date;
let outbox: EmailMessage[];
let db: ReturnType<typeof memoryStore>;
let deps: AuthDeps;
let inviteOnlyOn: boolean;

beforeEach(() => {
  clock = T0;
  outbox = [];
  db = memoryStore();
  inviteOnlyOn = false;
  deps = {
    store: db.store,
    limiter: memoryLimiter(),
    invites: {
      required: () => inviteOnlyOn,
      allows: async (email, code) => Boolean(openInvite(db.invites, email, code)),
    },
    email: () => ({ name: "mock", send: async (m) => void outbox.push(m) }),
    baseUrl: () => "https://vywal.test",
    now: () => clock,
    // Fast stand-ins; the argon2id test below uses the real thing.
    hash: async (p) => `h:${p}`,
    verify: async (h, p) => h === `h:${p}`,
    dummyHash: async () => "h:\u0000nobody",
  };
});

const later = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};
const tokenFrom = (m: EmailMessage) => new URL(m.link).searchParams.get("token")!;
const signUpAda = () => signUp(deps, { name: "Ada Obi", email: "Ada@Example.com", password: GOOD }, IP);

describe("sign up", () => {
  it("creates an unverified user with a hashed password and emails a 24-hour verify link", async () => {
    expect(await signUpAda()).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.users).toEqual([{ id: "u1", email: "ada@example.com", name: "Ada Obi", passwordHash: `h:${GOOD}`, emailVerified: null }]);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: "ada@example.com", subject: "Verify your email for Vywal" });
    expect(outbox[0]!.link).toMatch(/^https:\/\/vywal\.test\/api\/email\/verify\?token=[\w-]{43}$/);
    // Only the hash is stored, never the token in the link.
    const token = tokenFrom(outbox[0]!);
    expect(db.tokens.verify[0]!.tokenHash).not.toBe(token);
    expect(db.tokens.verify[0]!.expiresAt.getTime() - T0.getTime()).toBe(24 * 3600_000);
  });

  it("rejects bad input inline and creates nothing", async () => {
    const r = await signUp(deps, { name: "", email: "nope", password: "short" }, IP);
    expect(r).toMatchObject({ ok: false, error: "invalid_input" });
    if (!r.ok && r.error === "invalid_input") expect(Object.keys(r.fieldErrors).sort()).toEqual(["email", "name", "password"]);
    expect(db.users).toHaveLength(0);
  });

  it("refuses common passwords", async () => {
    const r = await signUp(deps, { name: "Ada", email: "ada@example.com", password: "Password123" }, IP);
    expect(r).toMatchObject({ ok: false, error: "invalid_input", fieldErrors: { password: expect.stringContaining("easy to guess") } });
  });

  it("duplicate email: same answer, no second user, and the inbox gets 'you already have an account' instead", async () => {
    await signUpAda();
    outbox.length = 0;
    const again = await signUp(deps, { name: "Someone", email: "ada@example.com", password: "another long pass" }, "198.51.100.1");
    expect(again).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.users).toHaveLength(1);
    expect(db.users[0]!.passwordHash).toBe(`h:${GOOD}`); // not overwritten
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.subject).toBe("You already have a Vywal account");
    expect(outbox[0]!.link).toBe("https://vywal.test/login?mode=forgot");
    expect(db.tokens.reset).toHaveLength(0); // someone else's sign-up can't mint a reset link
  });

  it("an email already used with Google: no duplicate, no password added, neutral answer", async () => {
    db.users.push({ id: "g1", email: "ada@example.com", name: "Ada", passwordHash: null, emailVerified: T0 });
    expect(await signUpAda()).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.users).toHaveLength(1);
    expect(db.users[0]!.passwordHash).toBeNull();
    expect(outbox[0]!.subject).toBe("You already have a Vywal account");
  });

  it("a sign-up race on the same email is treated as existing", async () => {
    const create = db.store.createUser;
    db.store.createUser = async (d, invite) => {
      await create(d, invite); // the other request wins...
      return create(d, invite); // ...so ours hits the unique index
    };
    expect(await signUpAda()).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.users).toHaveLength(1);
  });

  it("reports a failed send without saying anything about the account", async () => {
    deps.email = () => ({ name: "mock", send: async () => Promise.reject(new Error("smtp down")) });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await signUpAda()).toEqual({ ok: false, error: "email_failed" });
    expect(JSON.stringify(err.mock.calls)).not.toContain("token=");
    err.mockRestore();
  });
});

describe("verify email", () => {
  it("verifies once; the link can't be used twice", async () => {
    await signUpAda();
    const token = tokenFrom(outbox[0]!);
    expect(await verifyEmail(deps, token)).toEqual({ ok: true });
    expect(db.users[0]!.emailVerified).toEqual(T0);
    expect(await verifyEmail(deps, token)).toEqual({ ok: false, error: "invalid_token" });
  });

  it("expired token: refused after 24 hours", async () => {
    await signUpAda();
    later(24 * 3600_000);
    expect(await verifyEmail(deps, tokenFrom(outbox[0]!))).toEqual({ ok: false, error: "invalid_token" });
    expect(db.users[0]!.emailVerified).toBeNull();
  });

  it("refuses junk tokens without a lookup", async () => {
    expect(await verifyEmail(deps, "not-a-token")).toEqual({ ok: false, error: "invalid_token" });
    expect(await verifyEmail(deps, null)).toEqual({ ok: false, error: "invalid_token" });
  });

  it("resend replaces the old link and says the same for unknown emails", async () => {
    await signUpAda();
    const first = tokenFrom(outbox[0]!);
    expect(await resendVerification(deps, { email: "ada@example.com" }, IP)).toEqual({ ok: true });
    expect(await resendVerification(deps, { email: "nobody@example.com" }, IP)).toEqual({ ok: true });
    expect(outbox).toHaveLength(2);
    expect(await verifyEmail(deps, first)).toEqual({ ok: false, error: "invalid_token" });
    expect(await verifyEmail(deps, tokenFrom(outbox[1]!))).toEqual({ ok: true });
  });
});

describe("log in", () => {
  async function verifiedAda() {
    await signUpAda();
    await verifyEmail(deps, tokenFrom(outbox[0]!));
    outbox.length = 0;
  }

  it("logs in with the right password once the email is verified", async () => {
    await verifiedAda();
    expect(await authorizePassword(deps, { email: "ADA@example.com ", password: GOOD }, IP)).toEqual({
      ok: true,
      user: { id: "u1", email: "ada@example.com", name: "Ada Obi" },
    });
  });

  it("wrong password, unknown email and Google-only account all get the same answer", async () => {
    await verifiedAda();
    db.users.push({ id: "g1", email: "grace@example.com", name: "Grace", passwordHash: null, emailVerified: T0 });
    const verify = vi.spyOn(deps, "verify");
    for (const attempt of [
      { email: "ada@example.com", password: "wrong password here" },
      { email: "nobody@example.com", password: GOOD },
      { email: "grace@example.com", password: GOOD },
    ]) {
      expect(await authorizePassword(deps, attempt, IP)).toEqual({ ok: false, error: "invalid" });
    }
    // Every attempt ran a hash check, so timing doesn't tell them apart.
    expect(verify).toHaveBeenCalledTimes(3);
  });

  it("an unverified account can't log in, and gets a fresh link", async () => {
    await signUpAda();
    outbox.length = 0;
    expect(await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, IP)).toEqual({ ok: false, error: "unverified" });
    expect(outbox.map((m) => m.subject)).toEqual(["Verify your email for Vywal"]);
  });

  it("rate limit: the 11th attempt on one email in 15 minutes is refused even with the right password", async () => {
    await verifiedAda();
    const max = AUTH_LIMITS.login.email.max;
    for (let i = 0; i < max; i++) {
      // Different IPs, so only the per-email limit applies.
      await authorizePassword(deps, { email: "ada@example.com", password: "wrong password here" }, `198.51.100.${i}`);
    }
    expect(await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, "192.0.2.1")).toEqual({
      ok: false,
      error: "rate_limited",
    });
    later(AUTH_LIMITS.login.email.windowMs);
    expect(await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, "192.0.2.1")).toMatchObject({ ok: true });
  });

  it("rate limit: one IP trying many emails is cut off", async () => {
    const max = AUTH_LIMITS.login.ip.max;
    for (let i = 0; i < max; i++) await authorizePassword(deps, { email: `user${i}@example.com`, password: GOOD }, IP);
    expect(await authorizePassword(deps, { email: "fresh@example.com", password: GOOD }, IP)).toEqual({ ok: false, error: "rate_limited" });
  });

  it("stores no raw email or IP in the rate-limit keys", async () => {
    await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, IP);
    const keys = [...(deps.limiter as ReturnType<typeof memoryLimiter>).rows.keys()].join(" ");
    expect(keys).not.toContain("ada");
    expect(keys).not.toContain("203.0.113");
  });
});

describe("forgot and reset password", () => {
  it("full flow: link by email, new password works, old one doesn't, the link is single use", async () => {
    await signUpAda();
    await verifyEmail(deps, tokenFrom(outbox[0]!));
    outbox.length = 0;

    expect(await requestPasswordReset(deps, { email: "ada@example.com" }, IP)).toEqual({ ok: true, email: "ada@example.com" });
    expect(outbox[0]!.subject).toBe("Reset your Vywal password");
    expect(outbox[0]!.link).toMatch(/^https:\/\/vywal\.test\/reset-password\?token=[\w-]{43}$/);
    const token = tokenFrom(outbox[0]!);
    expect(await resetTokenIsValid(deps, token)).toBe(true);

    expect(await resetPassword(deps, { token, password: "a brand new phrase" })).toEqual({ ok: true });
    expect(await authorizePassword(deps, { email: "ada@example.com", password: "a brand new phrase" }, IP)).toMatchObject({ ok: true });
    expect(await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, IP)).toEqual({ ok: false, error: "invalid" });
    expect(await resetPassword(deps, { token, password: "yet another phrase" })).toEqual({ ok: false, error: "invalid_token" });
    expect(await resetTokenIsValid(deps, token)).toBe(false);
  });

  it("expired token: refused after 1 hour, password unchanged", async () => {
    await signUpAda();
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP);
    const token = tokenFrom(outbox.at(-1)!);
    later(3600_000);
    expect(await resetTokenIsValid(deps, token)).toBe(false);
    expect(await resetPassword(deps, { token, password: "a brand new phrase" })).toEqual({ ok: false, error: "invalid_token" });
    expect(db.users[0]!.passwordHash).toBe(`h:${GOOD}`);
  });

  it("a newer link cancels the older one", async () => {
    await signUpAda();
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP);
    const first = tokenFrom(outbox.at(-1)!);
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP);
    expect(await resetTokenIsValid(deps, first)).toBe(false);
    expect(await resetTokenIsValid(deps, tokenFrom(outbox.at(-1)!))).toBe(true);
  });

  it("unknown email: same answer, nothing sent", async () => {
    expect(await requestPasswordReset(deps, { email: "nobody@example.com" }, IP)).toEqual({ ok: true, email: "nobody@example.com" });
    expect(outbox).toHaveLength(0);
  });

  it("a Google-only user sets a password this way and can then log in with it", async () => {
    db.users.push({ id: "g1", email: "grace@example.com", name: "Grace", passwordHash: null, emailVerified: T0 });
    await requestPasswordReset(deps, { email: "grace@example.com" }, IP);
    expect(await resetPassword(deps, { token: tokenFrom(outbox[0]!), password: "grace's own phrase" })).toEqual({ ok: true });
    expect(await authorizePassword(deps, { email: "grace@example.com", password: "grace's own phrase" }, IP)).toMatchObject({ ok: true });
  });

  it("resetting also verifies an unverified email (the link proved the inbox)", async () => {
    await signUpAda();
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP);
    await resetPassword(deps, { token: tokenFrom(outbox.at(-1)!), password: "a brand new phrase" });
    expect(db.users[0]!.emailVerified).toEqual(T0);
  });

  it("the new password must meet the rules; the token stays usable", async () => {
    await signUpAda();
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP);
    const token = tokenFrom(outbox.at(-1)!);
    expect(await resetPassword(deps, { token, password: "short" })).toMatchObject({ ok: false, error: "invalid_input" });
    expect(await resetTokenIsValid(deps, token)).toBe(true);
  });

  it("defer runs the lookup and send after the answer", async () => {
    await signUpAda();
    outbox.length = 0;
    const queued: (() => Promise<unknown>)[] = [];
    await requestPasswordReset(deps, { email: "ada@example.com" }, IP, (work) => void queued.push(work));
    expect(outbox).toHaveLength(0);
    await queued[0]!();
    expect(outbox).toHaveLength(1);
  });

  it("rate limit: the 4th reset request for one email in an hour is refused", async () => {
    await signUpAda();
    for (let i = 0; i < AUTH_LIMITS.reset.email.max; i++) await requestPasswordReset(deps, { email: "ada@example.com" }, `198.51.100.${i}`);
    expect(await requestPasswordReset(deps, { email: "ada@example.com" }, "192.0.2.9")).toEqual({ ok: false, error: "rate_limited" });
  });
});

describe("sign-up rate limit", () => {
  it("the 4th sign-up for one email in an hour is refused", async () => {
    for (let i = 0; i < AUTH_LIMITS.signup.email.max; i++) await signUp(deps, { name: "A", email: "ada@example.com", password: GOOD }, `198.51.100.${i}`);
    expect(await signUp(deps, { name: "A", email: "ada@example.com", password: GOOD }, "192.0.2.9")).toEqual({ ok: false, error: "rate_limited" });
  });
});

describe("argon2id", () => {
  it("hashes with argon2id, verifies the right password only, and never stores the password", async () => {
    const h = await hashPassword(GOOD);
    expect(h.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(h).not.toContain(GOOD);
    expect(await verifyPassword(h, GOOD)).toBe(true);
    expect(await verifyPassword(h, `${GOOD}!`)).toBe(false);
    expect(await verifyPassword("not a hash", GOOD)).toBe(false);
  });
});

describe("invite-only sign-up (INVITE_ONLY)", () => {
  const ada = { name: "Ada Obi", email: "ada@example.com", password: GOOD };
  beforeEach(() => {
    inviteOnlyOn = true;
  });

  it("blocks a new email with no invite, creates nothing and sends nothing", async () => {
    expect(await signUp(deps, ada, IP)).toEqual({ ok: false, error: "invite_only" });
    expect(db.users).toHaveLength(0);
    expect(outbox).toHaveLength(0);
  });

  it("allows an email that was invited, and uses the invite up", async () => {
    db.invites.push({ email: "ada@example.com", codeHash: newInviteCode().codeHash, usedBy: null });
    expect(await signUp(deps, { ...ada, email: "ADA@example.com" }, IP)).toEqual({ ok: true, email: "ada@example.com" });
    expect(db.users).toHaveLength(1);
    expect(db.invites[0]!.usedBy).toBe("u1");
    expect(outbox[0]!.subject).toBe("Verify your email for Vywal");
  });

  it("allows any email with a valid invite code, once", async () => {
    const { code, codeHash } = newInviteCode();
    db.invites.push({ email: null, codeHash, usedBy: null });
    expect(await signUp(deps, ada, IP, code)).toMatchObject({ ok: true });
    // The same code can't make a second account.
    expect(await signUp(deps, { ...ada, email: "femi@example.com" }, IP, code)).toEqual({ ok: false, error: "invite_only" });
    expect(db.users.map((u) => u.email)).toEqual(["ada@example.com"]);
  });

  it("refuses a made-up or tampered code", async () => {
    const { code, codeHash } = newInviteCode();
    db.invites.push({ email: null, codeHash, usedBy: null });
    expect(await signUp(deps, ada, IP, `${code.slice(0, -1)}x`)).toEqual({ ok: false, error: "invite_only" });
    expect(await signUp(deps, ada, IP, "not-a-code")).toEqual({ ok: false, error: "invite_only" });
  });

  it("answers an existing account the same as any other uninvited email (no account leak)", async () => {
    inviteOnlyOn = false;
    await signUpAda();
    inviteOnlyOn = true;
    outbox = [];
    const existing = await signUp(deps, ada, IP);
    const unknown = await signUp(deps, { ...ada, email: "nobody@example.com" }, IP);
    expect(existing).toEqual(unknown);
    expect(outbox).toHaveLength(0);
  });

  it("an invite used up between the check and the insert creates no account", async () => {
    const { code, codeHash } = newInviteCode();
    db.invites.push({ email: null, codeHash, usedBy: null });
    const allows = deps.invites.allows;
    deps.invites.allows = async (e, c) => {
      const ok = await allows(e, c);
      db.invites[0]!.usedBy = "someone-else"; // another tab wins the race
      return ok;
    };
    expect(await signUp(deps, ada, IP, code)).toEqual({ ok: false, error: "invite_only" });
    expect(db.users).toHaveLength(0);
  });

  it("existing users keep logging in with their password", async () => {
    inviteOnlyOn = false;
    await signUpAda();
    await verifyEmail(deps, tokenFrom(outbox[0]!));
    inviteOnlyOn = true;
    expect(await authorizePassword(deps, { email: "ada@example.com", password: GOOD }, IP)).toMatchObject({ ok: true });
  });
});
