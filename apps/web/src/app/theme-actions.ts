"use server";

/**
 * Saves the signed-in user's theme choice (System, Light or Dark) to their account, so their other
 * devices pick it up. The browser has already set the cookie and applied it; this only persists it.
 * User is not a tenant table: the id comes from the verified session, never from the client.
 */
import { prisma } from "@vywal/db";
import { auth } from "@/lib/auth";
import { THEME_CHOICES, toDbTheme, type ThemeChoice } from "@/lib/theme";

export async function saveThemeAction(choice: ThemeChoice): Promise<{ ok: boolean }> {
  if (!(THEME_CHOICES as readonly unknown[]).includes(choice)) return { ok: false };
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { ok: false };
  await prisma.user.update({ where: { id: userId }, data: { theme: toDbTheme(choice) } });
  return { ok: true };
}
