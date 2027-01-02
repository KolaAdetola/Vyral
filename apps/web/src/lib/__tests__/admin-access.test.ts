/**
 * /admin access: an admin (email in ADMIN_EMAILS) gets the pages, numbers, exports and actions; a
 * signed-in non-admin and a logged-out visitor get a 404 from every layer (the proxy gate, each
 * data call, each server action and each CSV download). The database below records every call, so
 * the tests can prove no query, queue job or email happens for anyone else.
 */
import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id?: string; email?: string } } }));

/** Every model call made, as "model.method". */
const touched = vi.hoisted(() => [] as string[]);
const answers = vi.hoisted(
  () =>
    ({
      "user.findUnique": { email: "femi@example.com", name: "Femi", image: null },
      "emailCampaign.findUnique": { status: "PAUSED_CAP" },
      "emailSend.count": 3,
    }) as Record<string, unknown>,
);
const prisma = vi.hoisted(() => {
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, method: string) => async () => {
          touched.push(`${name}.${method}`);
          return answers[`${name}.${method}`] ?? (method === "count" ? 0 : method.startsWith("find") && method !== "findUnique" ? [] : {});
        },
      },
    );
  return new Proxy(
    {},
    {
      get: (_t, name: string) =>
        name === "$transaction" ? async (fn: (tx: unknown) => unknown) => (touched.push("$transaction"), fn(prisma)) : model(name),
    },
  ) as Record<string, unknown>;
});
const db = vi.hoisted(() => ({
  getAdminStats: vi.fn(async () => ({ range: "30d", users: {}, posts: {}, waitlist: { joinsPerDay: [] } })),
  listUsers: vi.fn(async () => ({ rows: [], total: 0, page: 1, pageSize: 25 })),
  usersForCsv: vi.fn(async () => [
    {
      id: "u1",
      maskedEmail: "f****@example.com",
      signedUpAt: "2027-01-01T00:00:00.000Z",
      method: "email",
      verified: true,
      plan: "FREE",
      posts: 0,
      productUpdates: false,
    },
  ]),
  listCampaigns: vi.fn(async () => []),
  campaignDetail: vi.fn(async () => null),
  recentAudit: vi.fn(async () => []),
  sentToday: vi.fn(async () => 0),
  resolveAudience: vi.fn(async () => ({ ok: true, recipients: [] })),
}));
const enqueue = vi.hoisted(() => vi.fn(async () => "job-1"));
const send = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("../auth", () => ({ auth: async () => session.current }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@vywal/db", () => ({
  ADMIN_RANGES: ["7d", "30d", "90d", "all"],
  dailyRows: () => [],
  maskEmail: (e: string) => `${e[0]}****@${e.split("@")[1]}`,
  recordWaitlistInvite: vi.fn(),
  undoWaitlistInvite: vi.fn(),
  prisma,
  ...db,
}));
vi.mock("../queue", () => ({ getQueue: () => ({ enqueue }) }));
vi.mock("../email", async (original) => ({ ...(await original<object>()), getEmailDriver: () => ({ send }) }));

const { adminCampaign, adminCampaigns, adminSendAudit, adminSendQuota, adminStats, adminUsers, parseRange } = await import("../admin-data");
const { requestIsAdmin, tokenIsAdmin } = await import("../admin-gate");
const { proxy } = await import("../../proxy");
const { revealEmailAction } = await import("../../app/admin/actions");
const { refreshStatsAction } = await import("../../app/admin/health/actions");
const emails = await import("../../app/admin/emails/actions");
const waitlist = await import("../../app/admin/waitlist/actions");
const { GET: dailyCsv } = await import("../../app/admin/export/daily/route");
const { GET: usersCsv } = await import("../../app/admin/export/users/route");
const { GET: waitlistCsv } = await import("../../app/admin/waitlist/export/route");

const SECRET = "test-secret-at-least-32-characters-long!!";
const ADMIN = "kola@example.com";
const signedInAs = (email: string) => (session.current = { user: { id: `u-${email}`, email } });

const ANNOUNCEMENT = { audience: "WAITLIST_ALL", template: "ANNOUNCEMENT", subject: "Hello", preheader: "", body: "News.", replyTo: ADMIN };

/** Every admin action, each called with harmless input. */
const ACTIONS: [string, () => Promise<unknown>][] = [
  ["reveal an email", () => revealEmailAction("u-femi")],
  ["refresh the numbers", () => refreshStatsAction()],
  ["count an audience", () => emails.countAction({ audience: "WAITLIST_ALL" })],
  ["send a test", () => emails.testAction(ANNOUNCEMENT)],
  ["send a campaign", () => emails.sendAction(ANNOUNCEMENT, 0)],
  ["resume a campaign", () => emails.resumeAction("c1")],
  ["count selected waitlist rows", () => waitlist.countSelectedAction(["w1"])],
  ["invite selected waitlist rows", () => waitlist.inviteSelectedAction(["w1"], 1)],
  ["invite one waitlist row", () => waitlist.inviteEntryAction({}, Object.assign(new FormData(), {}) as FormData)],
  ["create an invite code", () => waitlist.createInviteCodeAction()],
];

/** Every admin data read. */
const READS: [string, () => Promise<unknown>][] = [
  ["the numbers", () => adminStats("30d")],
  ["the users list", () => adminUsers(undefined, 1)],
  ["the campaigns", () => adminCampaigns()],
  ["one campaign", () => adminCampaign("c1")],
  ["the send log", () => adminSendAudit()],
  ["the send quota", () => adminSendQuota()],
];

/** Every CSV download. */
const EXPORTS: [string, () => Promise<Response>][] = [
  ["daily numbers", () => dailyCsv(new NextRequest("http://localhost:3000/admin/export/daily?range=7d"))],
  ["users", () => usersCsv(new NextRequest("http://localhost:3000/admin/export/users"))],
  ["waitlist", () => waitlistCsv()],
];

const nothingHappened = () => {
  expect(touched).toEqual([]);
  for (const f of Object.values(db)) expect(f).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", `${ADMIN}, other-admin@example.com`);
  vi.stubEnv("AUTH_SECRET", SECRET);
  session.current = null;
  touched.length = 0;
  for (const f of [...Object.values(db), enqueue, send]) f.mockClear();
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

  async function requestWith(token: Record<string, unknown> | null, cookieName = "authjs.session-token", secret = SECRET, path = "/admin") {
    const headers = new Headers();
    if (token) headers.set("cookie", `${cookieName}=${await encode({ token, secret, salt: cookieName })}`);
    return new NextRequest(`http://localhost:3000${path}`, { headers });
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

  const PATHS = [
    "/admin",
    "/admin/users",
    "/admin/waitlist",
    "/admin/posts",
    "/admin/usage",
    "/admin/health",
    "/admin/emails",
    "/admin/emails?tab=sent",
    "/admin/emails/c1",
    "/admin/export/daily?range=7d",
    "/admin/export/users",
    "/admin/waitlist/export",
  ];

  it.each(PATHS)("answers 404 on %s to a non-admin and a logged-out visitor, and lets an admin through", async (path) => {
    const femi = await proxy(await requestWith({ uid: "u2", email: "femi@example.com" }, undefined, undefined, path));
    const nobody = await proxy(await requestWith(null, undefined, undefined, path));
    const kola = await proxy(await requestWith({ uid: "u1", email: ADMIN }, undefined, undefined, path));
    expect(femi.status).toBe(404);
    expect(nobody.status).toBe(404);
    expect(kola.status).toBe(200);
    expect(kola.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("the admin data reads", () => {
  it.each(READS)("%s: 404 for a signed-in non-admin and a logged-out visitor, before any query", async (_name, read) => {
    signedInAs("femi@example.com");
    await expect(read()).rejects.toThrow("NEXT_NOT_FOUND");
    session.current = null;
    await expect(read()).rejects.toThrow("NEXT_NOT_FOUND");
    nothingHappened();
  });

  it("are read for an admin", async () => {
    signedInAs(ADMIN);
    await adminStats("7d");
    expect(db.getAdminStats).toHaveBeenCalledTimes(1);
    expect(db.getAdminStats.mock.calls[0]).toContain("7d");
    await adminUsers("kola", 2);
    expect((db.listUsers.mock.calls[0] as unknown[])[1]).toEqual({ q: "kola", page: 2 });
  });

  it("only take a known range from the URL", () => {
    expect(parseRange("90d")).toBe("90d");
    expect(parseRange(["all", "7d"])).toBe("all");
    expect(parseRange("1y")).toBe("30d");
    expect(parseRange(undefined)).toBe("30d");
  });
});

describe("the admin actions", () => {
  it.each(ACTIONS)("%s: 404 for a signed-in non-admin and a logged-out visitor, before anything runs", async (_name, act) => {
    signedInAs("femi@example.com");
    await expect(act()).rejects.toThrow("NEXT_NOT_FOUND");
    session.current = null;
    await expect(act()).rejects.toThrow("NEXT_NOT_FOUND");
    nothingHappened();
  });
});

describe("revealing an email", () => {
  it("works for an admin and is logged, with the user's id but never the email itself", async () => {
    signedInAs(ADMIN);
    expect(await revealEmailAction("u-femi")).toEqual({ email: "femi@example.com" });
    expect(console.info).toHaveBeenCalledWith("admin: email.reveal", expect.objectContaining({ admin: ADMIN, target: "u-femi" }));
    expect(touched).toContain("adminAuditEvent.create");
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("femi@example.com");
  });
});

describe("the CSV downloads", () => {
  it.each(EXPORTS)("%s: downloads for an admin, without caching, and is logged", async (_name, get) => {
    signedInAs(ADMIN);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(touched).toContain("adminAuditEvent.create");
  });

  it.each(EXPORTS)("%s: 404 for a non-admin and a logged-out visitor", async (_name, get) => {
    signedInAs("femi@example.com");
    expect((await get()).status).toBe(404);
    session.current = null;
    expect((await get()).status).toBe(404);
    nothingHappened();
  });

  it("the users CSV holds masked emails only", async () => {
    signedInAs(ADMIN);
    const text = await (await usersCsv(new NextRequest("http://localhost:3000/admin/export/users"))).text();
    expect(text).toContain("f****@example.com");
    expect(text).not.toContain("femi@example.com");
  });
});
