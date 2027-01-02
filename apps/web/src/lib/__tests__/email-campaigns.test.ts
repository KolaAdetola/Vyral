/**
 * Creating a campaign from /admin/emails: it records the campaign and queues it, and never sends
 * from the web request. The count the admin confirmed must match the audience at that moment;
 * empty audiences and beta invites to non-waitlist people are refused; a test goes to the admin only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudienceRecipient } from "@vywal/db";
import { countRecipients, createCampaign, sendTest, type CampaignDeps } from "../email-campaigns";

vi.mock("@vywal/db", () => ({ prisma: {}, maskEmail: (e: string) => `${e[0]}****@${e.split("@")[1]}`, resolveAudience: vi.fn() }));
vi.mock("../queue", () => ({ getQueue: () => ({ enqueue: vi.fn() }) }));

const ADMIN = "kola@example.com";
const person = (n: number, kind: AudienceRecipient["kind"] = "WAITLIST"): AudienceRecipient => ({
  kind,
  id: `${kind[0]}${n}`,
  email: `p${n}@example.com`,
  emailHash: `h${n}`,
  isAdmin: false,
});
const ANNOUNCEMENT = {
  audience: "WAITLIST_ALL",
  template: "ANNOUNCEMENT",
  subject: "Vywal is live",
  preheader: "",
  body: "Hello.\n\nIt's ready.",
  buttonLabel: "Open Vywal",
  buttonUrl: "https://vywal.example/app",
};

let recipients: AudienceRecipient[];
let deps: CampaignDeps & { [K in "create" | "enqueue" | "audit" | "send"]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret-at-least-32-characters-long!!");
  recipients = [person(1), person(2), person(3)];
  const send = vi.fn(async () => {});
  deps = {
    resolve: vi.fn(async () => ({ ok: true as const, recipients })),
    create: vi.fn(async () => ({ id: "c1" })),
    enqueue: vi.fn(async () => "job"),
    audit: vi.fn(async () => {}),
    send,
    email: () => ({ name: "mock" as const, send }),
    baseUrl: () => "https://vywal.example",
    userIdFor: async () => "u-kola",
    mask: (e: string) => `${e[0]}****@${e.split("@")[1]}`,
  };
});

describe("countRecipients", () => {
  it("counts after every exclusion, split by kind", async () => {
    recipients = [person(1), person(2), person(3, "USER")];
    expect(await countRecipients(deps, { audience: "WAITLIST_ALL" })).toEqual({ ok: true, count: 3, kinds: { waitlist: 2, users: 1 } });
  });

  it("explains a refused single address", async () => {
    deps.resolve = vi.fn(async () => ({ ok: false as const, error: "not_allowed" as const }));
    const r = await countRecipients(deps, { audience: "SINGLE", singleEmail: "stranger@example.com" });
    expect(r).toMatchObject({ ok: false, errors: { singleEmail: expect.stringContaining("can't email it") } });
  });
});

describe("createCampaign", () => {
  it("records the campaign, audits it and queues it, without sending anything", async () => {
    const r = await createCampaign(deps, ADMIN, ANNOUNCEMENT, 3);
    expect(r).toEqual({ ok: true, id: "c1", count: 3 });
    expect(deps.create).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Vywal is live",
        audience: "WAITLIST_ALL",
        createdBy: ADMIN,
        replyTo: ADMIN,
        recipients: 3,
        buttonUrl: "https://vywal.example/app",
      }),
      recipients,
    );
    expect(deps.audit).toHaveBeenCalledWith(ADMIN, "email.send", {
      target: "c1",
      meta: { audience: "WAITLIST_ALL", template: "ANNOUNCEMENT", count: 3 },
    });
    expect(deps.enqueue).toHaveBeenCalledWith("c1");
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("the audit record holds the audience and count, never an address", async () => {
    await createCampaign(deps, ADMIN, ANNOUNCEMENT, 3);
    expect(JSON.stringify(deps.audit.mock.calls[0]![2])).not.toMatch(/@/);
  });

  it("refuses when the audience changed since the admin confirmed, and returns the new count", async () => {
    const r = await createCampaign(deps, ADMIN, ANNOUNCEMENT, 2);
    expect(r).toMatchObject({ ok: false, count: 3, errors: { form: expect.stringContaining("now 3 people") } });
    expect(await createCampaign(deps, ADMIN, ANNOUNCEMENT, "3")).toMatchObject({ ok: false });
    expect(deps.create).not.toHaveBeenCalled();
    expect(deps.enqueue).not.toHaveBeenCalled();
  });

  it("refuses an empty audience", async () => {
    recipients = [];
    expect(await createCampaign(deps, ADMIN, ANNOUNCEMENT, 0)).toMatchObject({
      ok: false,
      count: 0,
      errors: { audience: expect.any(String) },
    });
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("refuses a beta invite to anyone not on the waitlist", async () => {
    recipients = [person(1, "USER")];
    const r = await createCampaign(
      deps,
      ADMIN,
      { ...ANNOUNCEMENT, audience: "SINGLE", singleEmail: "p1@example.com", template: "BETA_INVITE", buttonUrl: undefined },
      1,
    );
    expect(r).toMatchObject({ ok: false, errors: { template: expect.stringContaining("waitlist members only") } });
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("refuses a beta invite to the product-updates audience at validation", async () => {
    const r = await createCampaign(deps, ADMIN, { ...ANNOUNCEMENT, audience: "PRODUCT_UPDATES", template: "BETA_INVITE" }, 3);
    expect(r.ok).toBe(false);
    expect(deps.resolve).not.toHaveBeenCalled();
  });

  it("validates with the shared schema: no http links, no button on a plain message", async () => {
    expect(await createCampaign(deps, ADMIN, { ...ANNOUNCEMENT, buttonUrl: "http://vywal.example" }, 3)).toMatchObject({
      ok: false,
      errors: { buttonUrl: expect.any(String) },
    });
    expect((await createCampaign(deps, ADMIN, { ...ANNOUNCEMENT, template: "PLAIN" }, 3)).ok).toBe(false);
    expect((await createCampaign(deps, ADMIN, { ...ANNOUNCEMENT, subject: "" }, 3)).ok).toBe(false);
    expect(deps.create).not.toHaveBeenCalled();
  });
});

describe("sendTest", () => {
  it("sends to the signed-in admin only, marked as a test, with a real unsubscribe header", async () => {
    const r = await sendTest(deps, ADMIN, { ...ANNOUNCEMENT, audience: "SINGLE", singleEmail: "someone-else@example.com" });
    expect(r).toEqual({ ok: true, to: "k****@example.com" });
    expect(deps.send).toHaveBeenCalledTimes(1);
    const m = deps.send.mock.calls[0]![0] as { to: string; subject: string; headers: Record<string, string> };
    expect(m.to).toBe(ADMIN);
    expect(m.subject).toBe("[Test] Vywal is live");
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(deps.create).not.toHaveBeenCalled();
    expect(deps.enqueue).not.toHaveBeenCalled();
    expect(deps.audit).toHaveBeenCalledWith(ADMIN, "email.test", { meta: { template: "ANNOUNCEMENT", audience: "SINGLE" } });
  });

  it("a beta-invite test never creates a real invite", async () => {
    await sendTest(deps, ADMIN, { ...ANNOUNCEMENT, template: "BETA_INVITE", buttonUrl: undefined });
    const m = deps.send.mock.calls[0]![0] as { html: string };
    expect(m.html).toContain("https://vywal.example/login?mode=signup");
    expect(m.html).not.toContain("invite=");
  });

  it("reports a failed send without details", async () => {
    deps.send.mockRejectedValueOnce(new Error("Resend said no: key re_123"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendTest(deps, ADMIN, ANNOUNCEMENT)).toMatchObject({ ok: false, errors: { form: expect.any(String) } });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("re_123");
  });
});
