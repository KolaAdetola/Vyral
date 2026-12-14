import { createHash, randomBytes } from "node:crypto";

const UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

/** 64-char code_verifier from the RFC 7636 unreserved set. */
export function createCodeVerifier(length = 64): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => UNRESERVED[b % UNRESERVED.length]).join("");
}

/**
 * TikTok's Login Kit (desktop) documents code_challenge as the HEX SHA-256 of the verifier, not the
 * RFC 7636 base64url form. Only sent when TIKTOK_USE_PKCE=true; confirm against TikTok's docs if
 * that flag is ever turned on for web.
 */
export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("hex");
}

/** 32 random bytes, base64url: the OAuth `state`. */
export function createState(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this hash is stored server-side. */
export function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

/** RFC 7636 S256 challenge (base64url SHA-256), as Google expects. TikTok uses codeChallenge() above. */
export function s256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}
