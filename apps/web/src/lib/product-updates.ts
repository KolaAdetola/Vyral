/**
 * Product update emails: users opt in from Settings (User.productUpdates, off by default), and the
 * signed link in every such email turns them off again, no sign-in needed. The link is signed with
 * its own key (kind "user" in @vywal/shared/server), so a waitlist link can't act on an account.
 */
import { prisma } from "@vywal/db";
import { signatureMatches, unsubscribeSecret } from "@vywal/shared/server";

export interface ProductUpdatesStore {
  set(userId: string, on: boolean): Promise<void>;
}

export const prismaProductUpdatesStore: ProductUpdatesStore = {
  async set(userId, on) {
    await prisma.user.updateMany({ where: { id: userId }, data: { productUpdates: on } });
  },
};

export interface UserUnsubscribeDeps {
  store: ProductUpdatesStore;
  secret: () => string;
}

export const defaultUserUnsubscribeDeps = (): UserUnsubscribeDeps => ({
  store: prismaProductUpdatesStore,
  secret: () => unsubscribeSecret(process.env, "user"),
});

export function userUnsubscribeLinkIsValid(deps: Pick<UserUnsubscribeDeps, "secret">, id: unknown, signature: unknown): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 64 && signatureMatches(deps.secret(), id, signature);
}

/** Turn product updates off for the signed user id. A deleted account still "succeeds". */
export async function unsubscribeUser(
  deps: UserUnsubscribeDeps,
  id: unknown,
  signature: unknown,
): Promise<{ ok: true } | { ok: false; error: "invalid_link" }> {
  if (!userUnsubscribeLinkIsValid(deps, id, signature)) return { ok: false, error: "invalid_link" };
  await deps.store.set(id as string, false);
  return { ok: true };
}
