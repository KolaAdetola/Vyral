/**
 * Password hashing: argon2id with OWASP's recommended settings (19 MiB memory, 2 passes, 1 lane).
 * @node-rs/argon2 ships prebuilt binaries for Vercel's Linux and for Windows/macOS dev machines, and
 * Next keeps it out of the bundle by default. Passwords are never logged or returned.
 */
import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/** Algorithm.Argon2id; the package's const enum can't be imported with isolatedModules. */
const ARGON2ID = 2;
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

/** Constant-time inside argon2. False for a wrong password and for a malformed stored hash. */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

/**
 * Verified against when the email has no password, so "no such account" and "wrong password"
 * take the same time and can't be told apart. The hash of random bytes nobody knows, made once per
 * server instance (nothing hash-shaped is committed to the repo).
 */
let dummy: Promise<string> | undefined;
export function dummyPasswordHash(): Promise<string> {
  return (dummy ??= hashPassword(randomBytes(32).toString("base64url")));
}
