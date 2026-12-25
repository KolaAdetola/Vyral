import { describe, expect, it } from "vitest";
import { provisionUser } from "../provision";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in; only the shape the code uses matters */

/** In-memory stand-in for the four tables the transaction touches. */
function fakeDb() {
  const users: { id: string; email: string; name?: string | null; passwordHash?: string | null; emailVerified?: Date | null }[] = [];
  const authAccounts: Record<string, unknown>[] = [];
  const memberships: { userId: string; workspaceId: string; role: string }[] = [];
  const workspaces: { id: string; name: string }[] = [];
  const tx = {
    user: {
      findUnique: async ({ where }: any) => users.find((x) => x.email === where.email) ?? null,
      create: async ({ data }: any) => {
        const u = { id: `u${users.length + 1}`, ...data };
        users.push(u);
        return u;
      },
      update: async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) if (v !== undefined) (u as any)[k] = v;
        return u;
      },
    },
    authAccount: {
      upsert: async ({ where, create }: any) => {
        const k = where.provider_providerAccountId;
        let a = authAccounts.find((x) => x.provider === k.provider && x.providerAccountId === k.providerAccountId);
        if (!a) authAccounts.push((a = { ...create })); // exactly what would be written
        return a;
      },
    },
    membership: { count: async ({ where }: any) => memberships.filter((m) => m.userId === where.userId).length },
    workspace: {
      create: async ({ data }: any) => {
        const ws = { id: `ws${workspaces.length + 1}`, name: data.name };
        workspaces.push(ws);
        memberships.push({ userId: data.memberships.create.userId, workspaceId: ws.id, role: data.memberships.create.role });
        return ws;
      },
    },
  };
  const db = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as any;
  return { db, users, authAccounts, memberships, workspaces };
}

const identity = { provider: "google", providerAccountId: "g-123", email: "Ada@Example.com", name: "Ada Obi" };

describe("provisionUser (first Google sign-in)", () => {
  it("creates the user and links the identity, but no workspace (that happens on /welcome)", async () => {
    const f = fakeDb();
    const id = await provisionUser(f.db, identity);
    expect(f.users).toEqual([expect.objectContaining({ id, email: "ada@example.com" })]);
    expect(f.authAccounts).toEqual([{ userId: id, type: "oidc", provider: "google", providerAccountId: "g-123" }]);
    expect(f.workspaces).toEqual([]);
    expect(f.memberships).toEqual([]);
  });

  it("is idempotent: a second sign-in creates no new user, link or workspace", async () => {
    const f = fakeDb();
    const first = await provisionUser(f.db, identity);
    const second = await provisionUser(f.db, identity);
    expect(second).toBe(first);
    expect(f.users).toHaveLength(1);
    expect(f.authAccounts).toHaveLength(1);
    expect(f.workspaces).toHaveLength(0);
  });

  it("takes over an unverified email+password account: verifies it and clears that password", async () => {
    const f = fakeDb();
    // Someone registered this email with a password but never opened the verify link.
    f.users.push({ id: "u_pre", email: "ada@example.com", name: "Not Ada", passwordHash: "$argon2id$attacker", emailVerified: null });
    const now = new Date("2026-12-25T12:00:00Z");
    const id = await provisionUser(f.db, identity, now);
    expect(id).toBe("u_pre");
    expect(f.users[0]).toMatchObject({ passwordHash: null, emailVerified: now, name: "Ada Obi" });
  });

  it("keeps a verified account's password when the same person adds Google", async () => {
    const f = fakeDb();
    const verified = new Date("2026-12-01T00:00:00Z");
    f.users.push({ id: "u_pw", email: "ada@example.com", passwordHash: "$argon2id$mine", emailVerified: verified });
    await provisionUser(f.db, identity);
    expect(f.users[0]).toMatchObject({ passwordHash: "$argon2id$mine", emailVerified: verified });
    expect(f.authAccounts).toHaveLength(1);
  });

  it("stores no Google tokens on the AuthAccount", async () => {
    const f = fakeDb();
    await provisionUser(f.db, identity);
    const written = Object.keys(f.authAccounts[0]!);
    for (const field of ["access_token", "refresh_token", "id_token", "expires_at"]) expect(written).not.toContain(field);
  });
});
