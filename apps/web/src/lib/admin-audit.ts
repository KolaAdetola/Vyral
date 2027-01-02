/**
 * The admin audit log (AdminAuditEvent): who did what on /admin, and when. Email sends, test sends,
 * reveals, invites and CSV exports all write here, and a short line also goes to the server log.
 *
 * Who did what, never to whom: `target` is an id or a count and `meta` holds small facts (audience,
 * recipient count, template). A recipient's or revealed user's email address is never written.
 */
import { prisma, type Prisma } from "@vywal/db";

export type AuditAction =
  | "email.send"
  | "email.test"
  | "email.resume"
  | "email.reveal"
  | "waitlist.invite"
  | "waitlist.invite_code"
  | "export.waitlist"
  | "export.daily"
  | "export.users";

export interface AuditEntry {
  target?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

export type AuditWriter = (admin: string, action: AuditAction, entry?: AuditEntry) => Promise<void>;

/** Never blocks the admin's action: a failed write is logged and the action goes on. */
export const audit: AuditWriter = async (admin, action, { target = null, meta } = {}) => {
  console.info(`admin: ${action}`, { admin, target, ...meta });
  try {
    await prisma.adminAuditEvent.create({
      data: { admin, action, target, meta: (meta ?? undefined) as Prisma.InputJsonValue | undefined },
    });
  } catch (e) {
    console.error("admin: audit write failed", { action, error: e instanceof Error ? e.name : "unknown" });
  }
};
