/**
 * /admin access: an admin (email in ADMIN_EMAILS) gets the numbers; a signed-in non-admin and a
 * logged-out visitor get a 404 from every layer (the proxy gate, the data call, the reveal action
 * and the CSV download), and no query runs for them.
 */
import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id?: string; email?: string } } }));
const db = vi.hoisted(() => ({
  getAdminStats: vi.fn(async () => ({ range: "30d", users: {}, posts: {}, waitlist: { joinsPerDay: [] } })),
  findUnique: vi.fn(async () => ({ email: "femi@example.com" })),
}));

vi.mock("../auth", () => ({ auth: async () => session.current }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@vywal/db", () => ({
  ADMIN_RANGES: ["7d", "30d", "90d", "all"],
  getAdminStats: db.getAdminStats,
  dailyRows: () => [],
  prisma: { user: { findUnique: db.findUnique } },
}));

const { adminStats, parseRange } = await import("../admin-data");
const { requestIsAdmin, tokenIsAdmin } = await import("../admin-gate");
const { revealEmailAction } = await import("../../app/admin/actions");
const { GET: dailyCsv } = await import("../../app/admin/export/daily/route");

const SECRET = "test-secret-at-least-32-characters-long!!";
const ADMIN = "kola@example.com";
const signedInAs = (email: string) => (session.current = { user: { id: `u-${email}`, email } });

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", `${ADMIN}, other-admin@example.com`);
  vi.stubEnv("AUTH_SECRET", SECRET);
  session.current = null;
  db.getAdminStats.mockClear();
  db.findUnique.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the proxy gate", () => {
  it("passes only a signed-in user whose email is an admin", () => {
    expect(tokenIsAdmin({ uid: "u1", email: ADMIN })).toBe(true);
    expect(tokenIsAdmin({ uid: "u1", email: "KOLA@Example.com" })).toBe(true);
    expect(tokenIsAdmin({ uid: "u2", email: "femi@example.com" })).toBe(false);
    expect(tokenIsAdmin({ email: ADMIN })).toBe(false); // no Vywal user id: not a finished sign-in
    expect(tokenIsAdmin(null)).toBe(false);
  });

  async function requestWith(token: Record<string, unknown> | null, cookieName = "authjs.session-token", secret = SECRET) {
    const headers = new Headers();
    if (token) headers.set("cookie", `${cookieName}=${await encode({ token, secret, salt: cookieName })}`);
    return new NextRequest("http://localhost:3000/admin", { headers });
  }

  it("reads the real Auth.js session cookie", async () => {
    expect(await requestIsAdmin(await requestWith({ uid: "u1", email: ADMIN }))).toBe(true);
    expect(await requestIsAdmin(await requestWith({ uid: "u1", email: ADMIN }, "__Secure-authjs.session-token"))).toBe(true);
  });

  it("refuses a non-admin, a logged-out visitor and a forged cookie", async () => {
    expect(await requestIsAdmin(await requestWith({ uid: "u2", email: "femi@example.com" }))).toBe(false);
    expect(await requestIsAdmin(await requestWith(null))).toBe(false);
    expect(await requestIsAdmin(await requestWith({ uid: "u1", email: ADMIN }, "authjs.session-token", "some-other-secret-32-characters-long"))).toBe(false);
  });

  it("refuses everyone when ADMIN_EMAILS is empty", async () => {
    vi.stubEnv("ADMIN_EMAILS", "");
    expect(await requestIsAdmin(await requestWith({ uid: "u1", email: ADMIN }))).toBe(false);
  });
});

describe("the admin numbers", () => {
  it("are read for an admin", async () => {
    signedInAs(ADMIN);
    await adminStats("7d");
    expect(db.getAdminStats).toHaveBeenCalledTimes(1);
    expect(db.getAdminStats.mock.calls[0]).toContain("7d");
  });

  it("404 a signed-in non-admin before any query runs", async () => {
    signedInAs("femi@example.com");
    await expect(adminStats("30d")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(db.getAdminStats).not.toHaveBeenCalled();
  });

  it("404 a logged-out visitor before any query runs", async () => {
    await expect(adminStats("30d")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(db.getAdminStats).not.toHaveBeenCalled();
  });

  it("only take a known range from the URL", () => {
    expect(parseRange("90d")).toBe("90d");
    expect(parseRange(["all", "7d"])).toBe("all");
    expect(parseRange("1y")).toBe("30d");
    expect(parseRange(undefined)).toBe("30d");
  });
});

describe("revealing an email", () => {
  it("works for an admin and is logged without the email itself", async () => {
    signedInAs(ADMIN);
    expect(await revealEmailAction("u-femi")).toEqual({ email: "femi@example.com" });
    expect(console.info).toHaveBeenCalledWith("admin: email revealed", { admin: ADMIN, user: "u-femi", found: true });
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("femi@example.com");
  });

  it("404s a non-admin and a logged-out visitor without looking anyone up", async () => {
    signedInAs("femi@example.com");
    await expect(revealEmailAction("u-kola")).rejects.toThrow("NEXT_NOT_FOUND");
    session.current = null;
    await expect(revealEmailAction("u-kola")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(db.findUnique).not.toHaveBeenCalled();
  });
});

describe("the daily numbers CSV", () => {
  const get = () => dailyCsv(new NextRequest("http://localhost:3000/admin/export/daily?range=7d"));

  it("downloads for an admin", async () => {
    signedInAs(ADMIN);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("is a 404 for a non-admin and a logged-out visitor", async () => {
    signedInAs("femi@example.com");
    expect((await get()).status).toBe(404);
    session.current = null;
    expect((await get()).status).toBe(404);
    expect(db.getAdminStats).not.toHaveBeenCalled();
  });
});
