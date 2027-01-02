/**
 * Single-use tokens for email verification, password reset and invite links. 32 random bytes,
 * base64url (43 characters, matching authTokenSchema). Only the SHA-256 is stored: a leaked
 * database row can't be turned back into a working link. Lookups go by the hash's unique index.
 */
import { createHash, randomBytes } from "node:crypto";

export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60_000;
export const RESET_TOKEN_TTL_MS = 60 * 60_000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createAuthToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

/** A single-use invite code and the hash that's stored for it. */
export function newInviteCode(): { code: string; codeHash: string } {
  const { token, tokenHash } = createAuthToken();
  return { code: token, codeHash: tokenHash };
}

/** What an invite link points at. */
export const inviteLink = (baseUrl: string, code: string) => `${baseUrl}/login?mode=signup&invite=${encodeURIComponent(code)}`;
