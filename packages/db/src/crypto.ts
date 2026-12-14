import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for OAuth tokens at rest (CLAUDE.md rule 2).
 * Format: `v1:<iv>:<authTag>:<ciphertext>`, each part base64. The version prefix lets us rotate
 * the scheme later without guessing how an old row was written.
 *
 * Decrypt only at the moment of the platform call, and never log the result.
 */
const VERSION = "v1";
const IV_BYTES = 12;

function loadKey(rawKey: string | undefined = process.env.TOKEN_ENCRYPTION_KEY): Buffer {
  if (!rawKey) throw new Error("TOKEN_ENCRYPTION_KEY is not set");
  const key = Buffer.from(rawKey, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return key;
}

export function encryptToken(plaintext: string, rawKey?: string): string {
  const key = loadKey(rawKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptToken(stored: string, rawKey?: string): string {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    // Don't echo the stored value: it is (supposed to be) a secret.
    throw new Error("Encrypted token has an unknown format");
  }
  const [, ivB64, tagB64, ctB64] = parts as [string, string, string, string];
  const decipher = createDecipheriv("aes-256-gcm", loadKey(rawKey), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new Error("Could not decrypt token (wrong key or tampered data)");
  }
}
