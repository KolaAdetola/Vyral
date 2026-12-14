import { describe, expect, it } from "vitest";
import { hasRole, landingFor, resolveContext, type MembershipLookup } from "../permissions";

// Mirrors the seed: Kola is ADMIN of A and VIEWER of B; the manager is ADMIN of B only.
const memberships: Record<string, { workspaceId: string; role: "ADMIN" | "EDITOR" | "VIEWER" }[]> = {
  kola: [
    { workspaceId: "ws_a", role: "ADMIN" },
    { workspaceId: "ws_b", role: "VIEWER" },
  ],
  manager: [{ workspaceId: "ws_b", role: "ADMIN" }],
  orphan: [],
};
const lookup: MembershipLookup = { findMemberships: async (id) => memberships[id] ?? [] };

describe("resolveContext (workspace isolation)", () => {
  it("returns nothing without a signed-in user", async () => {
    expect(await resolveContext(undefined, lookup)).toBeNull();
  });

  it("defaults to the user's first workspace", async () => {
    expect(await resolveContext("kola", lookup)).toEqual({ userId: "kola", workspaceId: "ws_a", role: "ADMIN" });
  });

  it("a user in workspace B cannot get workspace A", async () => {
    expect(await resolveContext("manager", lookup, "ws_a")).toBeNull();
    expect(await resolveContext("manager", lookup)).toMatchObject({ workspaceId: "ws_b" });
  });

  it("uses the role of the requested membership, not the highest one", async () => {
    expect(await resolveContext("kola", lookup, "ws_b")).toMatchObject({ workspaceId: "ws_b", role: "VIEWER" });
  });

  it("returns nothing for a user with no workspace", async () => {
    expect(await resolveContext("orphan", lookup)).toBeNull();
  });
});

describe("hasRole", () => {
  const ctx = (role: "ADMIN" | "EDITOR" | "VIEWER") => ({ userId: "u", workspaceId: "w", role });
  it("ranks VIEWER < EDITOR < ADMIN", () => {
    expect(hasRole(ctx("VIEWER"), "EDITOR")).toBe(false);
    expect(hasRole(ctx("EDITOR"), "EDITOR")).toBe(true);
    expect(hasRole(ctx("ADMIN"), "EDITOR")).toBe(true);
  });
});

describe("landingFor", () => {
  const ctx = { userId: "u1", workspaceId: "ws1", role: "ADMIN" as const };
  it("sends someone with no session to /login", () => {
    expect(landingFor(undefined, null)).toBe("/login");
  });
  it("sends a signed-in user with no workspace to /welcome", () => {
    expect(landingFor("u1", null)).toBe("/welcome");
  });
  it("lets a user with a workspace stay", () => {
    expect(landingFor("u1", ctx)).toBeNull();
  });
});
