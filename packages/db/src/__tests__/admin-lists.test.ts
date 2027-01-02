/**
 * The admin lists can't leak either. As in admin-stats.test.ts, the fake database ignores every
 * `select` and answers with rows stuffed with sensitive values: plain emails, password hashes,
 * tokens, campaign bodies, titles and captions. None may reach the output.
 */
import { describe, expect, it } from "vitest";
import {
  campaignDetail,
  listCampaigns,
  listUsers,
  recentAudit,
  sentToday,
  userSearchWhere,
  usersForCsv,
  type AdminListsDb,
} from "../admin-lists";

/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled Prisma stand-in */

const SECRET = {
  email: "ada.secret@gmail.com",
  adminEmail: "kola.secret@example.com",
  passwordHash: "$argon2id$v=19$SECRET-HASH",
  access: "SECRET-ACCESS-TOKEN ya29.a0Af",
  body: "SECRET-BODY Hello Ada, your invite code is ABCD-1234",
  buttonUrl: "https://example.com/SECRET-LINK",
  replyTo: "SECRET-REPLY kola@example.com",
  title: "SECRET-TITLE Lagos food tour",
  caption: "SECRET-CAPTION follow for more",
  hash: "SECRET-EMAIL-HASH 9f86d0",
};
const d = (iso: string) => new Date(iso);

function leakyDb(): AdminListsDb {
  const user = {
    id: "u1",
    email: SECRET.email,
    name: SECRET.title,
    passwordHash: SECRET.passwordHash,
    createdAt: d("2027-01-14T09:00:00Z"),
    emailVerified: null,
    productUpdates: true,
    authAccounts: [{ provider: "credentials", access_token: SECRET.access }],
    memberships: [{ workspace: { plan: "CREATOR", name: SECRET.caption } }],
    posts: [{ sharedTitle: SECRET.title, sharedCaption: SECRET.caption }],
    _count: { posts: 4 },
  };
  const campaign = {
    id: "c1",
    createdAt: d("2027-01-14T10:00:00Z"),
    subject: "Your Vywal invite is ready",
    preheader: "Early access",
    template: "BETA_INVITE",
    audience: "WAITLIST_NOT_INVITED",
    body: SECRET.body,
    buttonLabel: "Open",
    buttonUrl: SECRET.buttonUrl,
    replyTo: SECRET.replyTo,
    status: "PAUSED_CAP",
    createdBy: SECRET.adminEmail,
    recipients: 3,
    sent: 1,
    failed: 1,
    skipped: 1,
    sentAt: null,
    resumeAt: d("2027-01-14T23:05:00Z"),
  };
  return {
    user: { count: async () => 1, findMany: async () => [user] },
    emailCampaign: { findMany: async () => [campaign], findUnique: async () => campaign },
    emailSend: {
      count: async () => 1,
      findMany: async () => [
        {
          maskedEmail: "a****@gmail.com",
          status: "FAILED",
          errorCode: "HTTP_422",
          emailHash: SECRET.hash,
          recipientId: "w1",
          email: SECRET.email,
        },
      ],
    },
    adminAuditEvent: {
      findMany: async () => [
        {
          createdAt: d("2027-01-14T10:00:00Z"),
          admin: SECRET.adminEmail,
          action: "email.send",
          target: "c1",
          meta: { audience: "WAITLIST_ALL", count: 3, body: SECRET.body },
        },
        { createdAt: d("2027-01-14T09:00:00Z"), admin: SECRET.adminEmail, action: "email.test", target: null, meta: "not an object" },
      ],
    },
  } as unknown as AdminListsDb;
}

const leaks = (value: unknown) => {
  const json = JSON.stringify(value);
  for (const v of Object.values(SECRET)) expect(json).not.toContain(v);
  expect(json).not.toMatch(/SECRET/);
};

describe("admin lists", () => {
  it("the users list and CSV rows hold masked emails and no hashes, tokens or content", async () => {
    const page = await listUsers(leakyDb(), { q: "ada" });
    leaks(page);
    leaks(await usersForCsv(leakyDb()));
    expect(page.rows[0]).toEqual({
      id: "u1",
      maskedEmail: "a****@gmail.com",
      signedUpAt: "2027-01-14T09:00:00.000Z",
      method: "email", // the fake says every user has a password
      verified: false,
      plan: "CREATOR",
      posts: 4,
      productUpdates: true,
    });
  });

  it("campaigns show counts and status, never the body, links, reply-to or the admin's full address", async () => {
    leaks(await listCampaigns(leakyDb()));
    const detail = await campaignDetail(leakyDb(), "c1");
    leaks(detail);
    expect(detail).toMatchObject({ status: "PAUSED_CAP", recipients: 3, pending: 1, createdBy: "k****@example.com" });
    expect(detail?.problems).toEqual([{ maskedEmail: "a****@gmail.com", status: "FAILED", errorCode: "HTTP_422" }]);
  });

  it("the audit log keeps only the audience and count from its details", async () => {
    const rows = await recentAudit(leakyDb(), { prefix: "email." });
    leaks(rows);
    expect(rows).toEqual([
      {
        at: "2027-01-14T10:00:00.000Z",
        admin: "k****@example.com",
        action: "email.send",
        target: "c1",
        count: 3,
        audience: "WAITLIST_ALL",
      },
      { at: "2027-01-14T09:00:00.000Z", admin: "k****@example.com", action: "email.test", target: null, count: null, audience: null },
    ]);
  });

  it("searches by part of the email, trimmed and capped", () => {
    expect(userSearchWhere("  Ada ")).toEqual({ email: { contains: "ada", mode: "insensitive" } });
    expect(userSearchWhere("")).toEqual({});
    expect(userSearchWhere("x".repeat(500)).email?.contains).toHaveLength(100);
  });

  it("counts today's sends from Lagos midnight", async () => {
    let where: any;
    await sentToday({ emailSend: { count: async (a: any) => ((where = a.where), 0) } } as any, d("2027-01-14T23:30:00Z"));
    // 23:30 UTC is 00:30 on the 15th in Lagos, so the day started at 23:00 UTC on the 14th.
    expect(where).toEqual({ status: "SENT", sentAt: { gte: d("2027-01-14T23:00:00Z") } });
  });
});
