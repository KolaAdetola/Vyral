/** Site-wide settings that come from env, so the legal pages never hardcode a personal address. */

/** The address for privacy, deletion and support requests (CONTACT_EMAIL). Null until it's set. */
export function contactEmail(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.CONTACT_EMAIL?.trim();
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}
