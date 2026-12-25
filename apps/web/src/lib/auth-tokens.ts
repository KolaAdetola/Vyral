/**
 * Single-use tokens for email verification and password reset links. 32 random bytes, base64url
 * (43 characters, matching authTokenSchema). Only the SHA-256 is stored: a leaked database row
 * can't be turned back into a working link. Lookups go by the hash's unique index.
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
