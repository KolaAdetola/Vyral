import { describe, expect, it, vi } from "vitest";

vi.mock("@vywal/db", () => ({ prisma: {}, workspaceDb: vi.fn(), decryptToken: (s: string) => s }));
vi.mock("@vywal/shared/server", () => ({ getStorage: vi.fn(), getTikTokApi: vi.fn(), getYouTubeApi: vi.fn() }));

const { deleteAccount, planDeletion } = await import("../account-deletion");
type Store = import("../account-deletion").DeletionStore;
type Role = "ADMIN" | "EDITOR" | "VIEWER";

const t = (n: number) => new Date(2026, 0, n);

/** A tiny in-memory database: two workspaces, each with its own accounts and files. */
function world() {
  const users: Record<string, { email: string }> = {
    u_a: { email: "Ada@Example.com" },
    u_b: { email: "bola@example.com" },
    u_c: { email: "chi@example.com" },
  };
  const workspaces: Record<string, { name: string; members: { userId: string; role: Role; joinedAt: Date }[] }> = {
    ws_a: { name: "Ada's videos", members: [{ userId: "u_a", role: "ADMIN", joinedAt: t(1) }] },
    ws_b: { name: "Bola's brand", members: [{ userId: "u_b", role: "ADMIN", joinedAt: t(1) }] },
  };
  const accounts: Record<string, { id: string; platform: string; encryptedAccessToken: string; encryptedRefreshToken: string | null }[]> = {
    ws_a: [
      { id: "acc_a_yt", platform: "YOUTUBE", encryptedAccessToken: "at", encryptedRefreshToken: "rt" },
      { id: "acc_a_tt", platform: "TIKTOK", encryptedAccessToken: "at2", encryptedRefreshToken: null },
    ],
    ws_b: [{ id: "acc_b_yt", platform: "YOUTUBE", encryptedAccessToken: "bt", encryptedRefreshToken: "brt" }],
  };
  const files: Record<string, string[]> = {
    ws_a: ["ws/ws_a/videos/v1.mp4", "ws/ws_a/thumbs/v1.jpg"],
    ws_b: ["ws/ws_b/videos/v2.mp4"],
  };
  const credits: { workspaceId: string; from: string; to: string }[] = [];
  const calls: string[] = [];

  const store: Store = {
    findUser: async (id) => users[id] ?? null,
    memberships: async (userId) =>
      Object.entries(workspaces)
        .filter(([, w]) => w.members.some((m) => m.userId === userId))
        .map(([id, w]) => ({ workspaceId: id, workspaceName: w.name, members: w.members })),
    handOver: async (workspaceId, from, to) => {
      calls.push("handOver");
      credits.push({ workspaceId, from, to });
    },
    connectedAccounts: async (ws) => accounts[ws] ?? [],
    fileKeys: async (ws) => files[ws] ?? [],
    deleteRows: async ({ userId, workspaceIds }) => {
      calls.push("deleteRows");
      for (const id of workspaceIds) {
        delete workspaces[id];
        delete accounts[id];
      }
      for (const w of Object.values(workspaces)) w.members = w.members.filter((m) => m.userId !== userId);
      delete users[userId];
    },
  };

  const revoked: string[] = [];
  const deleted: string[] = [];
  const deps = {
    store,
    revoke: vi.fn(async (a: { id: string }) => {
      calls.push("revoke");
      revoked.push(a.id);
    }),
    deleteFile: vi.fn(async (k: string) => {
      calls.push("deleteFile");
      deleted.push(k);
    }),
    log: vi.fn(),
  };
  return { users, workspaces, accounts, files, credits, calls, revoked, deleted, deps };
}

describe("planDeletion", () => {
  const solo = { workspaceId: "w1", workspaceName: "Solo", members: [{ userId: "me", role: "ADMIN" as Role, joinedAt: t(1) }] };

  it("deletes a workspace where the user is the only member", () => {
    expect(planDeletion("me", [solo])).toEqual({ ok: true, deleteWorkspaces: [{ id: "w1", name: "Solo" }], leave: [] });
  });

  it("leaves a shared workspace, handing content to the longest-standing other admin", () => {
    const shared = {
      workspaceId: "w2",
      workspaceName: "Team",
      members: [
        { userId: "me", role: "ADMIN" as Role, joinedAt: t(1) },
        { userId: "new_admin", role: "ADMIN" as Role, joinedAt: t(9) },
        { userId: "old_admin", role: "ADMIN" as Role, joinedAt: t(2) },
        { userId: "editor", role: "EDITOR" as Role, joinedAt: t(1) },
      ],
    };
    expect(planDeletion("me", [solo, shared])).toEqual({
      ok: true,
      deleteWorkspaces: [{ id: "w1", name: "Solo" }],
      leave: [{ workspaceId: "w2", newOwnerId: "old_admin" }],
    });
  });

  it("refuses when the user is the last admin of a workspace with other members", () => {
    const shared = {
      workspaceId: "w3",
      workspaceName: "Team",
      members: [
        { userId: "me", role: "ADMIN" as Role, joinedAt: t(1) },
        { userId: "editor", role: "EDITOR" as Role, joinedAt: t(2) },
      ],
    };
    const plan = planDeletion("me", [solo, shared]);
    expect(plan.ok).toBe(false);
    expect(plan).toMatchObject({ error: expect.stringContaining("only admin of “Team”") });
  });
});

describe("deleteAccount", () => {
  it("needs the user's own email, typed in any case", async () => {
    const w = world();
    expect(await deleteAccount("u_a", "someone@else.com", w.deps)).toMatchObject({ ok: false, status: 400 });
    expect(w.users.u_a).toBeDefined();
    expect(w.deps.revoke).not.toHaveBeenCalled();
    expect(await deleteAccount("u_a", "  ada@example.COM ", w.deps)).toEqual({ ok: true });
  });

  it("revokes platform access, deletes the rows, then deletes the files", async () => {
    const w = world();
    await deleteAccount("u_a", "ada@example.com", w.deps);
    expect(w.revoked).toEqual(["acc_a_yt", "acc_a_tt"]);
    expect(w.deleted).toEqual(["ws/ws_a/videos/v1.mp4", "ws/ws_a/thumbs/v1.jpg"]);
    expect(w.users.u_a).toBeUndefined();
    expect(w.workspaces.ws_a).toBeUndefined();
    // Files go last, so a failed row delete never leaves posts pointing at missing videos.
    expect(w.calls).toEqual(["revoke", "revoke", "deleteRows", "deleteFile", "deleteFile"]);
  });

  it("workspace isolation: deleting A never touches B's workspace, accounts or files", async () => {
    const w = world();
    await deleteAccount("u_a", "ada@example.com", w.deps);
    expect(w.workspaces.ws_b?.members).toEqual([{ userId: "u_b", role: "ADMIN", joinedAt: t(1) }]);
    expect(w.accounts.ws_b).toHaveLength(1);
    expect(w.revoked).not.toContain("acc_b_yt");
    expect(w.deleted.some((k) => k.startsWith("ws/ws_b/"))).toBe(false);
    expect(w.users.u_b).toBeDefined();
  });

  it("in a shared workspace the user only leaves: nothing there is revoked or deleted", async () => {
    const w = world();
    w.workspaces.ws_b!.members.push({ userId: "u_c", role: "EDITOR", joinedAt: t(3) });
    await deleteAccount("u_c", "chi@example.com", w.deps);
    expect(w.credits).toEqual([{ workspaceId: "ws_b", from: "u_c", to: "u_b" }]);
    expect(w.revoked).toEqual([]);
    expect(w.deleted).toEqual([]);
    expect(w.workspaces.ws_b?.members.map((m) => m.userId)).toEqual(["u_b"]);
    expect(w.users.u_c).toBeUndefined();
  });

  it("a last admin of a shared workspace is refused and nothing changes", async () => {
    const w = world();
    w.workspaces.ws_b!.members.push({ userId: "u_c", role: "EDITOR", joinedAt: t(3) });
    expect(await deleteAccount("u_b", "bola@example.com", w.deps)).toMatchObject({ ok: false, status: 409 });
    expect(w.calls).toEqual([]);
    expect(w.users.u_b).toBeDefined();
  });

  it("still deletes the account when a revoke or a file delete fails, and logs no tokens", async () => {
    const w = world();
    w.deps.revoke.mockRejectedValueOnce(new Error("network"));
    w.deps.deleteFile.mockRejectedValueOnce(new Error("r2 down"));
    expect(await deleteAccount("u_a", "ada@example.com", w.deps)).toEqual({ ok: true });
    expect(w.users.u_a).toBeUndefined();
    expect(w.deps.log).toHaveBeenCalledWith("file delete failed during account deletion", {
      count: 1,
      keys: ["ws/ws_a/videos/v1.mp4"],
    });
    const logged = JSON.stringify(w.deps.log.mock.calls);
    expect(logged).not.toMatch(/"at"|"rt"|"at2"/);
  });

  it("an unknown user is a 404", async () => {
    const w = world();
    expect(await deleteAccount("nobody", "x@y.z", w.deps)).toMatchObject({ ok: false, status: 404 });
  });
});
