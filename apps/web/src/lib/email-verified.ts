/**
 * Connecting a platform and publishing need a verified email (Google sign-ins are verified by
 * Google; email sign-ups by the link). Password accounts can't log in unverified anyway, so this is
 * a second check on the server, not the only one. User is not a tenant table: bare client is correct.
 */
import { prisma } from "@vywal/db";

export async function emailIsVerified(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { emailVerified: true } });
  return Boolean(user?.emailVerified);
}

export const VERIFY_EMAIL_FIRST = "Verify your email before you connect accounts or publish. Check your inbox for the link.";
