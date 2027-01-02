"use server";

/**
 * Saves the signed-in user's product updates choice. User is not a tenant table: the id comes from
 * the verified session, never from the client.
 */
import { auth } from "@/lib/auth";
import { prismaProductUpdatesStore } from "@/lib/product-updates";

export async function saveProductUpdatesAction(on: boolean): Promise<{ ok: boolean }> {
  if (typeof on !== "boolean") return { ok: false };
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { ok: false };
  await prismaProductUpdatesStore.set(userId, on);
  return { ok: true };
}
