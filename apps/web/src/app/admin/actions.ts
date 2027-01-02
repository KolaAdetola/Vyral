"use server";

/**
 * Admin-only: show one recent user's full email. The admin page masks every email (k****@gmail.com);
 * this is the "Reveal" button. It checks ADMIN_EMAILS again on the server (a server action is a
 * public endpoint), and each reveal goes in the audit log with who asked and which user id, never the email.
 */
import { prisma } from "@vywal/db";
import { requireAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";

export interface RevealResult {
  email?: string;
  error?: string;
}

export async function revealEmailAction(userId: string): Promise<RevealResult> {
  const admin = await requireAdmin();
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 64) return { error: "That user wasn't found." };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  await audit(admin, "email.reveal", { target: userId, meta: { found: Boolean(user) } });
  return user ? { email: user.email } : { error: "That user wasn't found." };
}
