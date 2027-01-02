/**
 * Email and password sign-up and sign-in, alongside Google (auth.ts). Pure logic over an AuthStore,
 * so it is tested without a database; prismaAuthStore at the bottom is the real one.
 *
 * Rules:
 *  - Never reveal whether an email has an account. Sign-up, resend and forgot-password give the
 *    same answer either way; log in says only "Email or password is incorrect".
 *  - Sign-up with an email that already exists (Google or password) creates nothing: that inbox
 *    gets an "you already have an account" email instead of a verify link.
 *  - A password account can't log in until its email is verified. A Google-only user can add a
 *    password through "Forgot password" (the reset link proves they own the inbox).
 *  - Tokens are single use, stored as SHA-256 only: verify 24 hours, reset 1 hour.
 *  - Passwords, tokens and links are never logged. Errors are logged by name only.
 *
 * Invite-only (INVITE_ONLY, invites.ts): a NEW account needs an open invite for the email or a
 * valid invite code. That check runs before the account lookup and never depends on it, so the
 * "invite-only" answer can't reveal who has an account. The invite is claimed in the same
 * transaction that creates the user.
 *
 * Users and tokens are not tenant tables (no workspace yet), so the bare client is correct here.
 * The first workspace is made on /welcome, exactly as after Google sign-in (workspaces.ts).
 */
import { prisma } from "@vywal/db";
import { forgotPasswordSchema, logInSchema, resetPasswordSchema, signUpSchema, authTokenSchema } from "@vywal/shared";
import { accountExistsMessage, resetPasswordMessage, verifyEmailMessage } from "./auth-emails";
import { createAuthToken, hashToken, RESET_TOKEN_TTL_MS, VERIFY_TOKEN_TTL_MS } from "./auth-tokens";
import { appBaseUrl, getEmailDriver, type EmailDriver, type EmailMessage } from "./email";
import { claimInvite, InviteRequiredError, prismaInviteGate, type InviteGate } from "./invites";
import { dummyPasswordHash, hashPassword, verifyPassword } from "./password";
import { allowAttempt, prismaRateLimitStore, type RateLimitStore } from "./rate-limit";

export type TokenKind = "verify" | "reset";

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string | null;
  emailVerified: Date | null;
}

export interface AuthStore {
  findUserByEmail(email: string): Promise<AuthUser | null>;
  /**
   * Throws a unique violation (code P2002) if the email was taken in the meantime. With `invite`,
   * the invite is claimed in the same transaction; InviteRequiredError if it was used up meanwhile.
   */
  createUser(data: { email: string; name: string; passwordHash: string }, invite: { code: unknown } | null): Promise<{ id: string }>;
  /** Set a new password; also marks the email verified (the reset link proved the inbox). */
  setPassword(userId: string, passwordHash: string, now: Date): Promise<void>;
  markEmailVerified(userId: string, now: Date): Promise<void>;
  createToken(kind: TokenKind, data: { userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  /** Redeem a token atomically: only an unused, unexpired one, and only once. Returns its user. */
  consumeToken(kind: TokenKind, tokenHash: string, now: Date): Promise<{ userId: string } | null>;
  /** Is this token unused and unexpired? (For rendering the reset form.) */
  tokenIsValid(kind: TokenKind, tokenHash: string, now: Date): Promise<boolean>;
  /** Mark every other open token of this kind for this user used. */
  revokeTokens(kind: TokenKind, userId: string, now: Date): Promise<void>;
}

export interface AuthDeps {
  store: AuthStore;
  limiter: RateLimitStore;
  invites: InviteGate;
  email(): EmailDriver;
  baseUrl(): string;
  now(): Date;
  hash(password: string): Promise<string>;
  verify(storedHash: string, password: string): Promise<boolean>;
  dummyHash(): Promise<string>;
}

export function defaultAuthDeps(): AuthDeps {
  return {
    store: prismaAuthStore,
    limiter: prismaRateLimitStore,
    invites: prismaInviteGate,
    email: () => getEmailDriver(),
    baseUrl: () => appBaseUrl(),
    now: () => new Date(),
    hash: hashPassword,
    verify: verifyPassword,
    dummyHash: dummyPasswordHash,
  };
}

/** Field errors keyed by input name, for aria-describedby'd inline messages. */
export type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;

export type AuthFailure =
  | { ok: false; error: "invalid_input"; fieldErrors: FieldErrors }
  | { ok: false; error: "rate_limited" }
  | { ok: false; error: "email_failed" }
  | { ok: false; error: "invalid_token" }
  | { ok: false; error: "invite_only" };

function fieldErrors(issues: { path: (string | number)[]; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) {
    const k = i.path[0] as keyof FieldErrors;
    if (k && !out[k]) out[k] = i.message;
  }
  return out;
}

const isUniqueViolation = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

/** Send, or report failure without throwing. Only the error's name is logged: never the link. */
async function send(deps: AuthDeps, message: () => EmailMessage, what: string): Promise<boolean> {
  try {
    await deps.email().send(message());
    return true;
  } catch (e) {
    console.error(`auth email failed: ${what}`, { error: e instanceof Error ? e.name : "unknown" });
    return false;
  }
}

async function sendVerifyLink(deps: AuthDeps, user: { id: string; email: string; name: string | null }): Promise<boolean> {
  const now = deps.now();
  const { token, tokenHash } = createAuthToken();
  await deps.store.revokeTokens("verify", user.id, now);
  await deps.store.createToken("verify", { userId: user.id, tokenHash, expiresAt: new Date(now.getTime() + VERIFY_TOKEN_TTL_MS) });
  return send(deps, () => verifyEmailMessage(user.email, user.name, `${deps.baseUrl()}/api/email/verify?token=${token}`), "verify");
}

// ── Sign up ────────────────────────────────────────────────────────────────

export type SignUpResult = { ok: true; email: string } | AuthFailure;

/** `invite` is the code from an invite link (?invite=), if the visitor came with one. */
export async function signUp(deps: AuthDeps, input: unknown, ip: string, invite?: unknown): Promise<SignUpResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input", fieldErrors: fieldErrors(parsed.error.issues) };
  const { name, email, password } = parsed.data;
  if (!(await allowAttempt(deps.limiter, "signup", { ip, email }, deps.now()))) return { ok: false, error: "rate_limited" };

  // Before looking the email up, so this answer is the same whether or not it has an account.
  const inviteRequired = deps.invites.required();
  if (inviteRequired && !(await deps.invites.allows(email, invite))) return { ok: false, error: "invite_only" };

  // Hash first, whether or not the email is taken, so both paths take the same time.
  const passwordHash = await deps.hash(password);
  const existing = await deps.store.findUserByEmail(email);
  if (!existing) {
    try {
      const user = await deps.store.createUser({ email, name, passwordHash }, inviteRequired ? { code: invite } : null);
      const sent = await sendVerifyLink(deps, { id: user.id, email, name });
      return sent ? { ok: true, email } : { ok: false, error: "email_failed" };
    } catch (e) {
      if (e instanceof InviteRequiredError) return { ok: false, error: "invite_only" };
      if (!isUniqueViolation(e)) throw e;
      // Someone else signed up with this email a moment ago: treat it as existing.
    }
  }
  const base = deps.baseUrl();
  const sent = await send(deps, () => accountExistsMessage(email, `${base}/login`, `${base}/login?mode=forgot`), "exists");
  return sent ? { ok: true, email } : { ok: false, error: "email_failed" };
}

/** "Resend email" on the check-your-email screen. Same answer whether or not the email has an account. */
export async function resendVerification(deps: AuthDeps, input: unknown, ip: string): Promise<{ ok: true } | AuthFailure> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input", fieldErrors: fieldErrors(parsed.error.issues) };
  const { email } = parsed.data;
  if (!(await allowAttempt(deps.limiter, "verify", { ip, email }, deps.now()))) return { ok: false, error: "rate_limited" };
  const user = await deps.store.findUserByEmail(email);
  if (user && user.passwordHash && !user.emailVerified) {
    if (!(await sendVerifyLink(deps, user))) return { ok: false, error: "email_failed" };
  }
  return { ok: true };
}

/** The link in the verify email. */
export async function verifyEmail(deps: AuthDeps, token: unknown): Promise<{ ok: true } | { ok: false; error: "invalid_token" }> {
  const parsed = authTokenSchema.safeParse(token);
  if (!parsed.success) return { ok: false, error: "invalid_token" };
  const now = deps.now();
  const redeemed = await deps.store.consumeToken("verify", hashToken(parsed.data), now);
  if (!redeemed) return { ok: false, error: "invalid_token" };
  await deps.store.markEmailVerified(redeemed.userId, now);
  return { ok: true };
}

// ── Log in ─────────────────────────────────────────────────────────────────

export type LogInResult =
  | { ok: true; user: { id: string; email: string; name: string | null } }
  | { ok: false; error: "invalid" | "rate_limited" | "unverified" };

/** Auth.js Credentials authorize(). One message for unknown email, no password and wrong password. */
export async function authorizePassword(deps: AuthDeps, input: unknown, ip: string): Promise<LogInResult> {
  const parsed = logInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { email, password } = parsed.data;
  if (!(await allowAttempt(deps.limiter, "login", { ip, email }, deps.now()))) return { ok: false, error: "rate_limited" };

  const user = await deps.store.findUserByEmail(email);
  // Always run one argon2 verify, so a missing account takes as long as a wrong password.
  const matches = await deps.verify(user?.passwordHash ?? (await deps.dummyHash()), password);
  if (!user || !user.passwordHash || !matches) return { ok: false, error: "invalid" };

  if (!user.emailVerified) {
    // Right password, inbox not proven yet: send a fresh link (within the resend limit) and say so.
    if (await allowAttempt(deps.limiter, "verify", { ip, email }, deps.now())) await sendVerifyLink(deps, user);
    return { ok: false, error: "unverified" };
  }
  return { ok: true, user: { id: user.id, email: user.email, name: user.name } };
}

// ── Forgot and reset password ──────────────────────────────────────────────

/**
 * "Forgot password?". Same answer whether or not the email has an account. A Google-only user gets
 * a link too, which is how they add a password. `defer` lets the caller send after responding
 * (Next's after()), so the response time doesn't reveal whether an email was sent.
 */
export async function requestPasswordReset(
  deps: AuthDeps,
  input: unknown,
  ip: string,
  defer: (work: () => Promise<unknown>) => void | Promise<unknown> = (work) => work(),
): Promise<{ ok: true; email: string } | AuthFailure> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input", fieldErrors: fieldErrors(parsed.error.issues) };
  const { email } = parsed.data;
  if (!(await allowAttempt(deps.limiter, "reset", { ip, email }, deps.now()))) return { ok: false, error: "rate_limited" };

  await defer(async () => {
    const user = await deps.store.findUserByEmail(email);
    if (!user) return;
    const now = deps.now();
    const { token, tokenHash } = createAuthToken();
    await deps.store.revokeTokens("reset", user.id, now);
    await deps.store.createToken("reset", { userId: user.id, tokenHash, expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MS) });
    await send(deps, () => resetPasswordMessage(user.email, `${deps.baseUrl()}/reset-password?token=${token}`), "reset");
  });
  return { ok: true, email };
}

/** For the reset page: show the form, or "this link expired". Redeeming happens in resetPassword. */
export async function resetTokenIsValid(deps: AuthDeps, token: unknown): Promise<boolean> {
  const parsed = authTokenSchema.safeParse(token);
  return parsed.success && deps.store.tokenIsValid("reset", hashToken(parsed.data), deps.now());
}

export async function resetPassword(deps: AuthDeps, input: unknown): Promise<{ ok: true } | AuthFailure> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error.issues);
    // A malformed token is a bad link, not something to fix in the form.
    return errors.password ? { ok: false, error: "invalid_input", fieldErrors: errors } : { ok: false, error: "invalid_token" };
  }
  const passwordHash = await deps.hash(parsed.data.password);
  const now = deps.now();
  const redeemed = await deps.store.consumeToken("reset", hashToken(parsed.data.token), now);
  if (!redeemed) return { ok: false, error: "invalid_token" };
  await deps.store.setPassword(redeemed.userId, passwordHash, now);
  await deps.store.revokeTokens("reset", redeemed.userId, now);
  return { ok: true };
}

// ── The real store ─────────────────────────────────────────────────────────

const tokenTable = (kind: TokenKind) => (kind === "verify" ? prisma.emailVerificationToken : prisma.passwordResetToken);

export const prismaAuthStore: AuthStore = {
  findUserByEmail: (email) =>
    prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, passwordHash: true, emailVerified: true },
    }),
  createUser: ({ email, name, passwordHash }, invite) =>
    invite
      ? prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { email, name, passwordHash }, select: { id: true } });
          if (!(await claimInvite(tx, { email, code: invite.code, userId: user.id, now: new Date() }))) throw new InviteRequiredError();
          return user;
        })
      : prisma.user.create({ data: { email, name, passwordHash }, select: { id: true } }),
  async setPassword(userId, passwordHash, now) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { emailVerified: true } });
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash, ...(user?.emailVerified ? {} : { emailVerified: now }) },
    });
  },
  async markEmailVerified(userId, now) {
    await prisma.user.updateMany({ where: { id: userId, emailVerified: null }, data: { emailVerified: now } });
  },
  async createToken(kind, data) {
    // Same column names in both tables; the union of delegates needs one shape to call through.
    await (tokenTable(kind) as typeof prisma.emailVerificationToken).create({ data });
  },
  async consumeToken(kind, tokenHash, now) {
    const table = tokenTable(kind) as typeof prisma.emailVerificationToken;
    const row = await table.findUnique({ where: { tokenHash }, select: { id: true, userId: true } });
    if (!row) return null;
    // Atomic: two clicks at once, only one sets usedAt.
    const used = await table.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    return used.count === 1 ? { userId: row.userId } : null;
  },
  async tokenIsValid(kind, tokenHash, now) {
    const table = tokenTable(kind) as typeof prisma.emailVerificationToken;
    return (await table.count({ where: { tokenHash, usedAt: null, expiresAt: { gt: now } } })) === 1;
  },
  async revokeTokens(kind, userId, now) {
    const table = tokenTable(kind) as typeof prisma.emailVerificationToken;
    await table.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
  },
};
