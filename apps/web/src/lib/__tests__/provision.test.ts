import { describe, expect, it } from "vitest";
import { provisionUser } from "../provision";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in; only the shape the code uses matters */

/** In-memory stand-in for the four tables the transaction touches. */
function fakeDb() {
  const users: { id: string; email: string; name?: string | null }[] = [];
  const authAccounts: Record<string, unknown>[] = [];
  const memberships: { userId: string; workspaceId: string; role: string }[] = [];
  const workspaces: { id: string; name: string }[] = [];
  const tx = {
    user: {
      upsert: async ({ where, create }: any) => {
        let u = users.find((x) => x.email === where.email);
        if (!u) users.push((u = { id: `u${users.length + 1}`, ...create }));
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
  it("creates the user, links the identity and gives them their own workspace as ADMIN", async () => {
    const f = fakeDb();
    const id = await provisionUser(f.db, identity);
    expect(f.users).toEqual([expect.objectContaining({ id, email: "ada@example.com" })]);
    expect(f.authAccounts).toEqual([{ userId: id, type: "oidc", provider: "google", providerAccountId: "g-123" }]);
    expect(f.workspaces).toEqual([{ id: "ws1", name: "Ada's workspace" }]);
    expect(f.memberships).toEqual([{ userId: id, workspaceId: "ws1", role: "ADMIN" }]);
  });

  it("is idempotent: a second sign-in creates no new user, link or workspace", async () => {
    const f = fakeDb();
    const first = await provisionUser(f.db, identity);
    const second = await provisionUser(f.db, identity);
    expect(second).toBe(first);
    expect(f.users).toHaveLength(1);
    expect(f.authAccounts).toHaveLength(1);
    expect(f.workspaces).toHaveLength(1);
  });

  it("stores no Google tokens on the AuthAccount", async () => {
    const f = fakeDb();
    await provisionUser(f.db, identity);
    const written = Object.keys(f.authAccounts[0]!);
    for (const field of ["access_token", "refresh_token", "id_token", "expires_at"]) expect(written).not.toContain(field);
  });
});
