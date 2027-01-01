/**
 * First sign-in provisioning (PHASES.md step 2): find or create the user, link the Google sign-in
 * identity (provider + account id only; we never store Google sign-in tokens). It creates no
 * workspace: a signed-in user with no membership is sent to /welcome to create one
 * (see workspaces.ts and landingFor in permissions.ts).
 *
 * Google sign-in is identity only. It never creates or touches a SocialAccount (CLAUDE.md rule 3).
 * User and AuthAccount are not tenant tables, so the bare client is correct here.
 */
import type { Prisma, PrismaClient } from "@vywal/db";
import { InviteRequiredError } from "./invites";

export interface SignInIdentity {
  provider: string;
  providerAccountId: string;
  email: string;
  name?: string | null;
  image?: string | null;
}

type Db = Pick<PrismaClient, "$transaction">;

export interface ProvisionOptions {
  /**
   * Invite-only: called inside the transaction only when a NEW user was just created. False
   * (the invite was used up meanwhile) rolls the new user back with InviteRequiredError.
   */
  claimInvite?: (tx: Prisma.TransactionClient, userId: string, email: string) => Promise<boolean>;
}

export async function provisionUser(db: Db, identity: SignInIdentity, now = new Date(), options: ProvisionOptions = {}): Promise<string> {
  const email = identity.email.trim().toLowerCase();
  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } });
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: {
            name: identity.name ?? undefined,
            image: identity.image ?? undefined,
            // An unverified email+password account with this address was made by someone who never
            // proved they own the inbox. Google just proved it, so the inbox owner takes the account
            // and that password stops working (no pre-registered account can be hijacked this way).
            ...(existing.emailVerified ? {} : { emailVerified: now, passwordHash: null }),
          },
        })
      : await tx.user.create({ data: { email, name: identity.name, image: identity.image, emailVerified: now } });
    if (!existing && options.claimInvite && !(await options.claimInvite(tx, user.id, email))) throw new InviteRequiredError();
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
    return user.id;
  });
}
