import { describe, expect, it } from "vitest";
import { createFirstWorkspace } from "../workspaces";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in; only the shape the code uses matters */

function fakeDb(opts: { conflictOnce?: boolean } = {}) {
  const workspaces: { id: string; name: string; purpose: string }[] = [];
  const memberships: { userId: string; workspaceId: string; role: string; createdAt: number }[] = [];
  const isolation: string[] = [];
  let conflict = opts.conflictOnce ?? false;
  const tx = {
    membership: {
      findFirst: async ({ where }: any) => {
        const m = memberships.filter((x) => x.userId === where.userId).sort((a, b) => a.createdAt - b.createdAt)[0];
        return m ? { workspaceId: m.workspaceId } : null;
      },
    },
    workspace: {
      create: async ({ data }: any) => {
        const ws = { id: `ws${workspaces.length + 1}`, name: data.name, purpose: data.purpose };
        workspaces.push(ws);
        const m = data.memberships.create;
        memberships.push({ userId: m.userId, workspaceId: ws.id, role: m.role, createdAt: memberships.length });
        return { id: ws.id };
      },
    },
  };
  const db = {
    $transaction: async (fn: (t: typeof tx) => unknown, o: any) => {
      isolation.push(o?.isolationLevel);
      if (conflict) {
        conflict = false;
        // Simulate the other submit committing first, then Postgres aborting this one.
        await tx.workspace.create({ data: { name: "Other tab", purpose: "OWN", memberships: { create: { userId: "u1", role: "ADMIN" } } } });
        throw Object.assign(new Error("serialization failure"), { code: "P2034" });
      }
      return fn(tx);
    },
  } as any;
  return { db, workspaces, memberships, isolation };
}

describe("createFirstWorkspace", () => {
  it("creates the workspace with its purpose and an ADMIN membership for the caller only", async () => {
    const f = fakeDb();
    const res = await createFirstWorkspace(f.db, "u1", { name: "  Ada Creates ", purpose: "CLIENT" });
    expect(res).toEqual({ workspaceId: "ws1", created: true });
    expect(f.workspaces).toEqual([{ id: "ws1", name: "Ada Creates", purpose: "CLIENT" }]);
    expect(f.memberships).toEqual([expect.objectContaining({ userId: "u1", workspaceId: "ws1", role: "ADMIN" })]);
    expect(f.isolation).toEqual(["Serializable"]);
  });

  it("a second submit returns the same workspace and creates nothing", async () => {
    const f = fakeDb();
    await createFirstWorkspace(f.db, "u1", { name: "Ada Creates", purpose: "OWN" });
    const again = await createFirstWorkspace(f.db, "u1", { name: "Something else", purpose: "TEAM" });
    expect(again).toEqual({ workspaceId: "ws1", created: false });
    expect(f.workspaces).toHaveLength(1);
    expect(f.memberships).toHaveLength(1);
  });

  it("user B gets their own workspace and never a membership in user A's", async () => {
    const f = fakeDb();
    await createFirstWorkspace(f.db, "userA", { name: "A", purpose: "OWN" });
    const b = await createFirstWorkspace(f.db, "userB", { name: "B", purpose: "TEAM" });
    expect(b).toEqual({ workspaceId: "ws2", created: true });
    expect(f.memberships.filter((m) => m.workspaceId === "ws1").map((m) => m.userId)).toEqual(["userA"]);
    expect(f.memberships.filter((m) => m.userId === "userB").map((m) => m.workspaceId)).toEqual(["ws2"]);
  });

  it("treats a serialization conflict as already created and makes no second workspace", async () => {
    const f = fakeDb({ conflictOnce: true });
    const res = await createFirstWorkspace(f.db, "u1", { name: "Ada Creates", purpose: "OWN" });
    expect(res).toEqual({ workspaceId: "ws1", created: false });
    expect(f.workspaces).toHaveLength(1);
  });

  it("rejects invalid input before touching the database", async () => {
    const f = fakeDb();
    await expect(createFirstWorkspace(f.db, "u1", { name: "   ", purpose: "OWN" })).rejects.toThrow();
    await expect(createFirstWorkspace(f.db, "u1", { name: "x", purpose: "NOPE" as never })).rejects.toThrow();
    expect(f.isolation).toEqual([]);
  });
});
