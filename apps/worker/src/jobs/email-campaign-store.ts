/**
 * The campaign job's database side. Campaigns, sends, waitlist entries and users are platform-level
 * tables (no workspaceId), so this uses the plain client; it never touches a tenant table.
 */
import { prisma, recheckRecipient, recordWaitlistInvite, undoWaitlistInvite, type PrismaClient } from "@vywal/db";
import type { CampaignStore } from "./email-campaign";

export function prismaCampaignStore(
  opts: { hash: (email: string) => string; adminEmails: ReadonlySet<string> },
  db: PrismaClient = prisma,
): CampaignStore {
  return {
    async campaign(id) {
      const c = await db.emailCampaign.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          audience: true,
          template: true,
          subject: true,
          preheader: true,
          body: true,
          buttonLabel: true,
          buttonUrl: true,
          replyTo: true,
        },
      });
      return c;
    },
    async setStatus(id, status, extra = {}) {
      await db.emailCampaign.update({ where: { id }, data: { status, ...extra } });
    },
    async failStaleClaims(id, before) {
      const r = await db.emailSend.updateMany({
        where: { campaignId: id, status: "SENDING", OR: [{ claimedAt: null }, { claimedAt: { lt: before } }] },
        data: { status: "FAILED", errorCode: "INTERRUPTED" },
      });
      return r.count;
    },
    async nextPending(id, take) {
      const rows = await db.emailSend.findMany({
        where: { campaignId: id, status: "PENDING" },
        orderBy: { createdAt: "asc" },
        take,
        select: { id: true, recipientKind: true, recipientId: true, emailHash: true },
      });
      return rows.map((r) => ({ id: r.id, kind: r.recipientKind, recipientId: r.recipientId, emailHash: r.emailHash }));
    },
    async claim(sendId, at) {
      const r = await db.emailSend.updateMany({ where: { id: sendId, status: "PENDING" }, data: { status: "SENDING", claimedAt: at } });
      return r.count === 1;
    },
    async release(sendId) {
      await db.emailSend.updateMany({ where: { id: sendId, status: "SENDING" }, data: { status: "PENDING", claimedAt: null } });
    },
    async finish(sendId, outcome) {
      await db.emailSend.update({
        where: { id: sendId },
        data:
          outcome.status === "SENT"
            ? { status: "SENT", sentAt: outcome.at, errorCode: null }
            : { status: outcome.status, errorCode: outcome.code },
      });
    },
    sentSince: (since) => db.emailSend.count({ where: { status: "SENT", sentAt: { gte: since } } }),
    recheck: (record, single) =>
      recheckRecipient(db, { kind: record.kind, id: record.recipientId, emailHash: record.emailHash }, { ...opts, single }),
    async refreshTotals(id) {
      const groups = await db.emailSend.groupBy({ by: ["status"], where: { campaignId: id }, _count: { _all: true } });
      const n = (...s: string[]) => groups.filter((g) => s.includes(g.status)).reduce((t, g) => t + g._count._all, 0);
      await db.emailCampaign.update({
        where: { id },
        data: { sent: n("SENT", "BOUNCED", "COMPLAINED"), failed: n("FAILED"), skipped: n("SKIPPED") },
      });
    },
    async recordInvite(entryId, email, codeHash, now) {
      const entry = await db.waitlistEntry.findUnique({ where: { id: entryId }, select: { invitedAt: true, createdAt: true } });
      await recordWaitlistInvite(db, entryId, { email, codeHash, joinedAt: entry?.createdAt ?? now }, now);
      return { previousInvitedAt: entry?.invitedAt ?? null };
    },
    undoInvite: (entryId, codeHash, previousInvitedAt) => undoWaitlistInvite(db, entryId, codeHash, previousInvitedAt),
  };
}
