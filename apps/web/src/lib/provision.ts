/**
 * First sign-in provisioning (PHASES.md step 2): find or create the user, link the Google sign-in
 * identity (provider + account id only; we never store Google sign-in tokens), and give a new user
 * their own workspace as ADMIN.
 *
 * Google sign-in is identity only. It never creates or touches a SocialAccount (CLAUDE.md rule 3).
 * User, AuthAccount and Membership are not tenant tables, so the bare client is correct here.
 */
import type { PrismaClient } from "@vywal/db";

export interface SignInIdentity {
  provider: string;
  providerAccountId: string;
  email: string;
  name?: string | null;
  image?: string | null;
}

type Db = Pick<PrismaClient, "$transaction">;

export async function provisionUser(db: Db, identity: SignInIdentity): Promise<string> {
  const email = identity.email.trim().toLowerCase();
  return db.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email },
      update: { name: identity.name ?? undefined, image: identity.image ?? undefined },
      create: { email, name: identity.name, image: identity.image, emailVerified: new Date() },
    });
    await tx.authAccount.upsert({
      where: {
        provider_providerAccountId: {
          provider: identity.provider,
          providerAccountId: identity.providerAccountId,
        },
      },
      update: {},
      create: {
        userId: user.id,
        type: "oidc",
        provider: identity.provider,
        providerAccountId: identity.providerAccountId,
      },
    });
    const memberships = await tx.membership.count({ where: { userId: user.id } });
    if (memberships === 0) {
      const firstName = identity.name?.split(" ")[0];
      await tx.workspace.create({
        data: {
          name: firstName ? `${firstName}'s workspace` : "My workspace",
          memberships: { create: { userId: user.id, role: "ADMIN" } },
        },
      });
    }
    return user.id;
  });
}
