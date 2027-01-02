/**
 * The database side of inviting a waitlist entry, shared by the per-row Invite on /admin/waitlist
 * (apps/web/src/lib/waitlist.ts) and the worker's Beta-invite campaigns, so both do exactly the same.
 */
import type { PrismaClient } from "@prisma/client";

type InviteDb = Pick<PrismaClient, "$transaction" | "invite" | "waitlistEntry">;

/** Revoke the entry's open invites, store a new one and mark the entry invited, all at once. */
export async function recordWaitlistInvite(
  db: InviteDb,
  id: string,
  { email, codeHash, joinedAt }: { email: string; codeHash: string; joinedAt: Date },
  now: Date,
): Promise<void> {
  await db.$transaction([
    db.invite.updateMany({ where: { waitlistEntryId: id, usedAt: null, revokedAt: null }, data: { revokedAt: now } }),
    db.invite.create({ data: { email, codeHash, waitlistEntryId: id, waitlistJoinedAt: joinedAt } }),
    db.waitlistEntry.update({ where: { id }, data: { invitedAt: now } }),
  ]);
}

/** Undo recordWaitlistInvite when the email couldn't be sent. */
export async function undoWaitlistInvite(db: InviteDb, id: string, codeHash: string, previousInvitedAt: Date | null): Promise<void> {
  await db.$transaction([
    db.invite.deleteMany({ where: { codeHash, usedAt: null } }),
    db.waitlistEntry.updateMany({ where: { id }, data: { invitedAt: previousInvitedAt } }),
  ]);
}
