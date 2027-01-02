/**
 * The proxy's gate for /admin/*: a signed-in admin passes, everyone else gets a real 404 (status
 * and page) before anything renders. Pages stream, and a notFound() thrown after streaming starts
 * would still answer 200, so the first check happens here. It is not the only one: every admin
 * page, action, download and data call checks ADMIN_EMAILS again on the server.
 */
import { getToken, type JWT } from "next-auth/jwt";
import type { NextRequest } from "next/server";
import { isAdminEmail } from "./admin";

type Env = Record<string, string | undefined>;

/** True when the session token belongs to a signed-in Vywal user whose email is in ADMIN_EMAILS. */
export function tokenIsAdmin(token: JWT | null, env: Env = process.env): boolean {
  if (!token || typeof token.uid !== "string") return false;
  return isAdminEmail(typeof token.email === "string" ? token.email : null, env);
}

/** Reads the Auth.js session cookie (the __Secure- name on https, the plain one locally). */
export async function requestIsAdmin(request: NextRequest, env: Env = process.env): Promise<boolean> {
  const secret = env.AUTH_SECRET;
  if (!secret) return false;
  for (const secureCookie of [true, false]) {
    const token = await getToken({ req: request, secret, secureCookie });
    if (token) return tokenIsAdmin(token, env);
  }
  return false;
}
