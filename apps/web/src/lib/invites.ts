/**
 * Invite-only sign-up (INVITE_ONLY). While it's on, a NEW account is created only for an email with
 * an open invite, or with a valid single-use invite code from an invite link. People who already
 * have an account keep logging in, by Google or by password, whatever the flag says.
 *
 * The check never depends on whether an email already has an account, so the "invite-only" answer
 * can't be used to find out who is signed up. The claim happens in the same transaction that
 * creates the user, so one code can never create two accounts.
 *
 * Invites and waitlist entries are not tenant tables (nobody has a workspace yet): the bare client
 * is correct here.
 */
import { prisma, type Prisma } from "@vywal/db";
import { inviteCodeSchema } from "@vywal/shared";
import { isProduction } from "@vywal/shared/server";
import { createAuthToken, hashToken } from "./auth-tokens";

type Env = Record<string, string | undefined>;

/** The invite code from an invite link, kept across the Google round trip. HttpOnly, 30 minutes. */
export const INVITE_COOKIE = "vywal_invite";
export const INVITE_COOKIE_MAX_AGE = 30 * 60;

/** On unless INVITE_ONLY says otherwise; off by default outside production so local sign-up just works. */
export function inviteOnly(env: Env = process.env): boolean {
  const flag = env.INVITE_ONLY?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return isProduction(env);
}

/** A well-formed code's hash, or null for anything else (missing, tampered, the wrong length). */
export function inviteCodeHash(code: unknown): string | null {
  const parsed = inviteCodeSchema.safeParse(typeof code === "string" ? code.trim() : code);
  return parsed.success ? hashToken(parsed.data) : null;
}

export function newInviteCode(): { code: string; codeHash: string } {
  const { token, tokenHash } = createAuthToken();
  return { code: token, codeHash: tokenHash };
}

/** What an invite link points at. */
export const inviteLink = (baseUrl: string, code: string) => `${baseUrl}/login?mode=signup&invite=${encodeURIComponent(code)}`;

export interface InviteGate {
  /** Is invite-only on right now? */
  required(): boolean;
  /** Is there an open (unused, not revoked) invite for this email, or for this code? */
  allows(email: string, code: unknown): Promise<boolean>;
}

export interface GoogleGateDeps extends InviteGate {
  userExists(email: string): Promise<boolean>;
}

/**
 * Google sign-in: existing users always pass; a new one needs an invite while invite-only is on.
 * Returns true, or the page to send a blocked visitor to.
 */
export async function googleSignInGate(deps: GoogleGateDeps, email: string, code: unknown): Promise<true | string> {
  if (!deps.required()) return true;
  const normalised = email.trim().toLowerCase();
  if (await deps.userExists(normalised)) return true;
  if (await deps.allows(normalised, code)) return true;
  return "/login?mode=signup&error=InviteOnly";
}

type Tx = Pick<Prisma.TransactionClient, "invite" | "waitlistEntry">;

const openInvite = { usedAt: null, revokedAt: null } as const;

/**
 * Inside the transaction that creates the user: use up the invite. The code wins when there is
 * one; otherwise the oldest open invite for the email. False when there is nothing left to claim
 * (someone used the code a moment ago), so the caller rolls the new account back.
 *
 * The person's waitlist entry is deleted here: /privacy promises we keep it only until they're
 * invited and sign up.
 */
export async function claimInvite(
  tx: Tx,
  { email, code, userId, now }: { email: string; code: unknown; userId: string; now: Date },
): Promise<boolean> {
  const normalised = email.trim().toLowerCase();
  const codeHash = inviteCodeHash(code);
  let claimed = false;
  if (codeHash) {
    const r = await tx.invite.updateMany({ where: { codeHash, ...openInvite }, data: { usedAt: now, usedByUserId: userId } });
    claimed = r.count === 1;
  }
  if (!claimed) {
    const invite = await tx.invite.findFirst({ where: { email: normalised, ...openInvite }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (invite) {
      const r = await tx.invite.updateMany({ where: { id: invite.id, ...openInvite }, data: { usedAt: now, usedByUserId: userId } });
      claimed = r.count === 1;
    }
  }
  if (claimed) await tx.waitlistEntry.deleteMany({ where: { email: normalised } });
  return claimed;
}

/** Thrown inside the create-user transaction when the invite was used up in the meantime. */
export class InviteRequiredError extends Error {
  constructor() {
    super("An invite is required to create an account");
    this.name = "InviteRequiredError";
  }
}

export const prismaInviteGate: GoogleGateDeps = {
  required: () => inviteOnly(),
  async allows(email, code) {
    const codeHash = inviteCodeHash(code);
    const or: Prisma.InviteWhereInput[] = [{ email: email.trim().toLowerCase() }];
    if (codeHash) or.push({ codeHash });
    return (await prisma.invite.count({ where: { ...openInvite, OR: or } })) > 0;
  },
  userExists: async (email) => (await prisma.user.count({ where: { email } })) > 0,
};
