/**
 * The email campaign job, against an in-memory store that behaves like the real one (claims only
 * take PENDING records, finish overwrites). Covers: each person gets one email however often the
 * job runs, a crashed run's claim is never resent, the daily cap pauses and queues the next Lagos
 * day, people who unsubscribed meanwhile are skipped, the send rate, and beta invites undone when
 * their email fails.
 */
import { describe, expect, it } from "vitest";
import { EmailConfigError, EmailSendError, type EmailMessage } from "@vywal/shared/server";
import type { Logger } from "../jobs/publish";
import {
  handleEmailCampaign,
  lagosMidnight,
  nextResumeAt,
  STALE_CLAIM_MS,
  type CampaignDeps,
  type CampaignForSend,
  type CampaignStore,
  type SendRecord,
} from "../jobs/email-campaign";

type Status = "PENDING" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";
interface Row extends SendRecord {
  status: Status;
  code?: string;
  claimedAt?: Date;
  sentAt?: Date;
  address: string | null; // what recheck returns: null once they've unsubscribed
}

const T0 = new Date("2027-01-14T10:00:00Z"); // 11:00 in Lagos

function setup(
  opts: {
    rows?: number;
    template?: CampaignForSend["template"];
    audience?: string;
    cap?: number;
    sentEarlierToday?: number;
    send?: (m: EmailMessage) => Promise<void>;
    log?: Logger;
  } = {},
) {
  let now = T0.getTime();
  const campaign: CampaignForSend = {
    id: "c1",
    status: "QUEUED",
    audience: opts.audience ?? "WAITLIST_ALL",
    template: opts.template ?? "ANNOUNCEMENT",
    subject: "Vywal news",
    preheader: "What's new",
    body: "First paragraph.\n\nSecond paragraph.",
    buttonLabel: null,
    buttonUrl: null,
    replyTo: "kola@example.com",
  };
  const rows: Row[] = Array.from({ length: opts.rows ?? 3 }, (_, i) => ({
    id: `s${i + 1}`,
    kind: "WAITLIST",
    recipientId: `w${i + 1}`,
    emailHash: `h${i + 1}`,
    status: "PENDING",
    address: `person${i + 1}@example.com`,
  }));
  const earlier = Array.from({ length: opts.sentEarlierToday ?? 0 }, () => new Date(T0.getTime() - 60 * 60_000));
  const invites = new Map<string, string>(); // entryId -> codeHash
  const statuses: string[] = [];

  const store: CampaignStore = {
    campaign: async () => ({ ...campaign }),
    setStatus: async (_id, status, extra) => {
      campaign.status = status;
      statuses.push(status);
      if (extra?.resumeAt !== undefined) (campaign as { resumeAt?: Date | null }).resumeAt = extra.resumeAt;
    },
    failStaleClaims: async (_id, before) => {
      let n = 0;
      for (const r of rows)
        if (r.status === "SENDING" && (!r.claimedAt || r.claimedAt < before)) ((r.status = "FAILED"), (r.code = "INTERRUPTED"), n++);
      return n;
    },
    nextPending: async (_id, take) => rows.filter((r) => r.status === "PENDING").slice(0, take),
    claim: async (id, at) => {
      const r = rows.find((x) => x.id === id)!;
      if (r.status !== "PENDING") return false;
      r.status = "SENDING";
      r.claimedAt = at;
      return true;
    },
    release: async (id) => {
      const r = rows.find((x) => x.id === id)!;
      if (r.status === "SENDING") ((r.status = "PENDING"), (r.claimedAt = undefined));
    },
    finish: async (id, outcome) => {
      const r = rows.find((x) => x.id === id)!;
      r.status = outcome.status;
      if (outcome.status === "SENT") r.sentAt = outcome.at;
      else r.code = outcome.code;
    },
    sentSince: async (since) =>
      [...earlier, ...rows.filter((r) => r.status === "SENT").map((r) => r.sentAt!)].filter((t) => t >= since).length,
    recheck: async (record) => rows.find((r) => r.id === record.id)!.address,
    refreshTotals: async () => {},
    recordInvite: async (entryId, _email, codeHash) => (invites.set(entryId, codeHash), { previousInvitedAt: null }),
    undoInvite: async (entryId, codeHash) => {
      if (invites.get(entryId) === codeHash) invites.delete(entryId);
    },
  };

  const sent: EmailMessage[] = [];
  const sleeps: number[] = [];
  const resumes: { startAfter: Date; key: string }[] = [];
  let inviteN = 0;
  const deps: CampaignDeps = {
    store,
    email: () => ({
      name: "mock",
      send: async (m) => {
        if (opts.send) await opts.send(m);
        sent.push(m);
      },
    }),
    baseUrl: () => "https://vywal.test",
    links: {
      unsubscribe: (kind, id) => `https://vywal.test/unsubscribe?id=${id}&k=${kind}`,
      headers: (kind, id) => ({
        "List-Unsubscribe": `<https://vywal.test/api/unsubscribe?id=${id}&k=${kind}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }),
    },
    newInvite: (base) => ({ link: `${base}/login?invite=CODE${++inviteN}`, codeHash: `code-hash-${inviteN}` }),
    isAdminAddress: (e) => e === "kola@example.com",
    enqueueResume: async (_data, startAfter, key) => resumes.push({ startAfter, key }),
    cap: opts.cap ?? 90,
    rate: 2,
    now: () => new Date(now),
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    log: opts.log ?? { info: () => {}, warn: () => {} },
  };
  const run = handleEmailCampaign(deps);
  return {
    run: () => run({ id: "job", data: { campaignId: "c1" } }),
    rows,
    sent,
    sleeps,
    resumes,
    statuses,
    invites,
    campaign,
    advance: (ms: number) => (now += ms),
  };
}

describe("the email campaign job", () => {
  it("sends each person one email with the unsubscribe headers, reply-to and an idempotency key", async () => {
    const t = setup();
    await t.run();
    expect(t.sent.map((m) => m.to)).toEqual(["person1@example.com", "person2@example.com", "person3@example.com"]);
    expect(t.rows.every((r) => r.status === "SENT")).toBe(true);
    expect(t.sent[0]).toMatchObject({
      subject: "Vywal news",
      replyTo: "kola@example.com",
      idempotencyKey: "campaign:c1:h1",
      headers: {
        "List-Unsubscribe": "<https://vywal.test/api/unsubscribe?id=w1&k=WAITLIST>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });
    expect(t.sent[0]!.html).toContain("https://vywal.test/unsubscribe?id=w1&amp;k=WAITLIST");
    expect(t.sent[0]!.text).toContain("Kolawole Adetola (Vywal), Nigeria");
    expect(t.sent[0]!.text).toContain("because you joined the Vywal waitlist");
    expect(t.campaign.status).toBe("DONE");
  });

  it("is idempotent: running again sends nobody a second email", async () => {
    const t = setup();
    await t.run();
    await t.run();
    expect(t.sent).toHaveLength(3);
  });

  it("never resends a claim left behind by a run that died, even before it's five minutes old", async () => {
    const t = setup();
    t.rows[0]!.status = "SENDING";
    t.rows[0]!.claimedAt = new Date(T0.getTime() - 60_000); // a crash a minute ago; pg-boss retried
    await t.run();
    expect(t.sent.map((m) => m.to)).toEqual(["person2@example.com", "person3@example.com"]);
    expect(t.rows[0]).toMatchObject({ status: "FAILED", code: "INTERRUPTED" });
    expect(t.campaign.status).toBe("DONE");
  });

  it("marks an old claim failed at the start of a run", async () => {
    const t = setup();
    t.rows[1]!.status = "SENDING";
    t.rows[1]!.claimedAt = new Date(T0.getTime() - STALE_CLAIM_MS - 1);
    await t.run();
    expect(t.rows[1]).toMatchObject({ status: "FAILED", code: "INTERRUPTED" });
    expect(t.sent).toHaveLength(2);
  });

  it("skips someone who unsubscribed after the campaign was made", async () => {
    const t = setup();
    t.rows[1]!.address = null;
    await t.run();
    expect(t.sent.map((m) => m.to)).toEqual(["person1@example.com", "person3@example.com"]);
    expect(t.rows[1]).toMatchObject({ status: "SKIPPED", code: "UNSUBSCRIBED" });
  });

  it("keeps to the send rate: 2 a second means 500 ms between emails", async () => {
    const t = setup();
    await t.run();
    expect(t.sleeps).toEqual([500, 500, 500]);
  });

  describe("the daily cap", () => {
    it("pauses at the cap, counting today's earlier sends, and queues the next Lagos day at 00:05", async () => {
      const t = setup({ rows: 5, cap: 4, sentEarlierToday: 2 });
      await t.run();
      expect(t.sent).toHaveLength(2);
      expect(t.rows.map((r) => r.status)).toEqual(["SENT", "SENT", "PENDING", "PENDING", "PENDING"]);
      expect(t.campaign.status).toBe("PAUSED_CAP");
      expect(t.resumes).toEqual([{ startAfter: new Date("2027-01-14T23:05:00Z"), key: "campaign:c1:resume:2027-01-14" }]);
    });

    it("carries on where it stopped the next day, without resending", async () => {
      const t = setup({ rows: 5, cap: 2 });
      await t.run();
      expect(t.sent).toHaveLength(2);
      t.advance(14 * 60 * 60_000); // 01:00 the next Lagos day: a fresh allowance
      await t.run();
      expect(t.sent).toHaveLength(4);
      t.advance(24 * 60 * 60_000);
      await t.run();
      expect(t.sent.map((m) => m.to)).toEqual([1, 2, 3, 4, 5].map((n) => `person${n}@example.com`));
      expect(t.campaign.status).toBe("DONE");
    });

    it("counts days from Lagos midnight", () => {
      expect(lagosMidnight(new Date("2027-01-14T22:59:00Z")).toISOString()).toBe("2027-01-13T23:00:00.000Z");
      expect(lagosMidnight(new Date("2027-01-14T23:00:00Z")).toISOString()).toBe("2027-01-14T23:00:00.000Z");
      expect(nextResumeAt(new Date("2027-01-14T22:59:00Z")).toISOString()).toBe("2027-01-14T23:05:00.000Z");
    });
  });

  describe("failures", () => {
    it("records a refused send with its HTTP code only, and carries on", async () => {
      const t = setup({ send: async (m) => (m.to === "person2@example.com" ? Promise.reject(new EmailSendError(422)) : undefined) });
      await t.run();
      expect(t.rows.map((r) => r.status)).toEqual(["SENT", "FAILED", "SENT"]);
      expect(t.rows[1]!.code).toBe("HTTP_422");
    });

    it("retries a rate-limited send before giving up", async () => {
      let tries = 0;
      const t = setup({ rows: 1, send: async () => (++tries < 3 ? Promise.reject(new EmailSendError(429)) : undefined) });
      await t.run();
      expect(tries).toBe(3);
      expect(t.rows[0]!.status).toBe("SENT");
    });

    it("stops without using up the list when email isn't set up", async () => {
      const t = setup({ send: async () => Promise.reject(new EmailConfigError("RESEND_API_KEY is not set")) });
      await t.run();
      expect(t.rows.map((r) => r.status)).toEqual(["PENDING", "PENDING", "PENDING"]);
      expect(t.campaign.status).toBe("FAILED");
    });
  });

  describe("beta invites", () => {
    it("creates an invite per person and puts the link in their email", async () => {
      const t = setup({ template: "BETA_INVITE", audience: "WAITLIST_NOT_INVITED", rows: 2 });
      await t.run();
      expect([...t.invites.keys()]).toEqual(["w1", "w2"]);
      expect(t.sent[0]!.html).toContain("https://vywal.test/login?invite=CODE1");
      expect(t.sent[1]!.html).toContain("https://vywal.test/login?invite=CODE2");
    });

    it("undoes the invite when its email fails", async () => {
      const t = setup({
        template: "BETA_INVITE",
        rows: 2,
        send: async (m) => (m.to === "person1@example.com" ? Promise.reject(new EmailSendError(500)) : undefined),
      });
      await t.run();
      expect([...t.invites.keys()]).toEqual(["w2"]);
    });

    it("undoes the invite and keeps the person pending when email isn't set up", async () => {
      const t = setup({ template: "BETA_INVITE", rows: 1, send: async () => Promise.reject(new EmailConfigError("not set")) });
      await t.run();
      expect(t.invites.size).toBe(0);
      expect(t.rows[0]!.status).toBe("PENDING");
    });

    it("never invites a user account, only waitlist members", async () => {
      const t = setup({ template: "BETA_INVITE", rows: 1 });
      t.rows[0]!.kind = "USER";
      await t.run();
      expect(t.sent).toHaveLength(0);
      expect(t.rows[0]).toMatchObject({ status: "SKIPPED", code: "NOT_ON_WAITLIST" });
    });
  });

  it("logs ids, counts and codes, never an address", async () => {
    const lines: unknown[] = [];
    const log = { info: (...a: unknown[]) => void lines.push(a), warn: (...a: unknown[]) => void lines.push(a) };
    const t = setup({ log, send: async (m) => (m.to === "person2@example.com" ? Promise.reject(new EmailSendError(422)) : undefined) });
    t.rows[0]!.status = "SENDING"; // an interrupted claim, logged as a count
    await t.run();
    const json = JSON.stringify(lines);
    expect(json).toContain("HTTP_422");
    expect(json).not.toMatch(/@example\.com/);
    expect(json).not.toContain("paragraph");
  });
});
