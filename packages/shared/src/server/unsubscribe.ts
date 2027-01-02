/**
 * Signed unsubscribe links, used by the web app (waitlist and invite emails) and the worker (admin
 * campaigns). Two kinds, each with its own signing key, so a waitlist link can never act on a user:
 *  - waitlist: /unsubscribe?id=<entry id>&t=<sig>         marks the waitlist entry unsubscribed
 *  - user:     /unsubscribe?id=<user id>&t=<sig>&k=user    turns the user's product updates off
 * Keys are derived from AUTH_SECRET, so no new secret is needed; changing AUTH_SECRET retires old links.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export type UnsubscribeKind = "waitlist" | "user";

const CONTEXT: Record<UnsubscribeKind, string> = {
  waitlist: "vywal:waitlist-unsubscribe:v1",
  user: "vywal:user-updates-unsubscribe:v1",
};

function authSecret(env: Env): string {
  const base = env.AUTH_SECRET?.trim();
  if (!base) throw new Error("AUTH_SECRET must be set to sign unsubscribe links");
  return base;
}

export function unsubscribeSecret(env: Env = process.env, kind: UnsubscribeKind = "waitlist"): string {
  return createHmac("sha256", authSecret(env)).update(CONTEXT[kind]).digest("hex");
}

export function unsubscribeSignature(secret: string, id: string): string {
  return createHmac("sha256", secret).update(id).digest("base64url");
}

export function signatureMatches(secret: string, id: string, signature: unknown): boolean {
  if (typeof signature !== "string" || signature.length > 64) return false;
  const expected = Buffer.from(unsubscribeSignature(secret, id));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const query = (secret: string, id: string, kind: UnsubscribeKind) =>
  `id=${encodeURIComponent(id)}&t=${unsubscribeSignature(secret, id)}${kind === "user" ? "&k=user" : ""}`;

/** The footer link: a page that confirms, with an option to delete a waitlist entry. */
export const unsubscribeLink = (baseUrl: string, secret: string, id: string, kind: UnsubscribeKind = "waitlist") =>
  `${baseUrl}/unsubscribe?${query(secret, id, kind)}`;

/** RFC 8058 one-click unsubscribe, which Gmail and Yahoo show as an "Unsubscribe" button. */
export const unsubscribeHeaders = (baseUrl: string, secret: string, id: string, kind: UnsubscribeKind = "waitlist") => ({
  "List-Unsubscribe": `<${baseUrl}/api/unsubscribe?${query(secret, id, kind)}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

/**
 * A keyed hash of a lowercased email. Campaign send records keep this (and a masked address)
 * instead of the address itself, so the same person is never sent one campaign twice and a bounced
 * address can be excluded later, without the table holding anyone's email.
 */
export function emailHash(email: string, env: Env = process.env): string {
  const key = createHmac("sha256", authSecret(env)).update("vywal:email-hash:v1").digest();
  return createHmac("sha256", key).update(email.trim().toLowerCase()).digest("hex");
}
