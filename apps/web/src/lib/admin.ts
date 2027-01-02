/**
 * Who is a Vywal admin: the signed-in user's email is in ADMIN_EMAILS (comma separated, any case).
 * Checked on the server for every admin page, action and download. Anyone else, signed in or not,
 * gets a 404, so the admin pages don't even show that they exist. Nothing links to them.
 */
import { notFound } from "next/navigation";
import { auth } from "./auth";

type Env = Record<string, string | undefined>;

export function adminEmails(env: Env = process.env): Set<string> {
  return new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes("@")),
  );
}

export function isAdminEmail(email: string | null | undefined, env: Env = process.env): boolean {
  if (!email) return false;
  return adminEmails(env).has(email.trim().toLowerCase());
}

/** The signed-in admin's email, or null. For route handlers, which answer 404 themselves. */
export async function currentAdmin(): Promise<string | null> {
  const session = await auth();
  const email = session?.user?.email ?? null;
  return session?.user?.id && isAdminEmail(email) ? email!.toLowerCase() : null;
}

/** For pages and server actions: the admin's email, or a 404. */
export async function requireAdmin(): Promise<string> {
  const email = await currentAdmin();
  if (!email) notFound();
  return email;
}
