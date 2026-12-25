/**
 * Keeps connected TikTok accounts' nickname and avatar current. TikTok's avatar URLs are signed
 * (`x-expires`) and its CDN answers 403 once they expire, so a URL stored at connect time breaks
 * within days. The accounts page re-reads TikTok's user info for any account whose copy is over 24
 * hours old, or whose avatar URL has already expired. Connect stores a fresh copy (tiktok-connect.ts).
 *
 * Tenant data: every query goes through workspaceDb(ctx.workspaceId). The avatar URL and tokens are
 * never logged, only the account id and an error code.
 */
import { workspaceDb } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import { getTikTokApi, type TikTokUser } from "@vywal/shared/server";
import type { WorkspaceContext } from "./permissions";
import { freshTikTokCredentials } from "./tiktok-session";

export const PROFILE_MAX_AGE_MS = 24 * 60 * 60_000;

/** The `x-expires` time of a signed CDN URL, or null when it has none (or isn't a URL). */
export function signedUrlExpiry(url: string | null | undefined): Date | null {
  if (!url) return null;
  try {
    const raw = new URL(url).searchParams.get("x-expires");
    const sec = raw ? Number(raw) : NaN;
    return Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000) : null;
  } catch {
    return null;
  }
}

export function profileIsStale(
  account: { profileRefreshedAt: Date | null; avatarUrl: string | null },
  now = new Date(),
): boolean {
  if (!account.profileRefreshedAt) return true;
  if (now.getTime() - account.profileRefreshedAt.getTime() >= PROFILE_MAX_AGE_MS) return true;
  const expiry = signedUrlExpiry(account.avatarUrl);
  return expiry !== null && expiry.getTime() <= now.getTime();
}

export interface ProfileDeps {
  /** A usable access token, refreshed if needed; null when the account isn't a TikTok account here. */
  accessToken(accountId: string): Promise<string | null>;
  userInfo(accessToken: string): Promise<TikTokUser>;
}

export function defaultProfileDeps(ctx: WorkspaceContext): ProfileDeps {
  return {
    accessToken: async (id) => (await freshTikTokCredentials(ctx, id))?.accessToken ?? null,
    userInfo: (token) => getTikTokApi().userInfo(token),
  };
}

/**
 * Re-read every stale, active TikTok account in this workspace. Never throws: a failure leaves the
 * old copy in place (the avatar falls back to initials) and is retried on the next page load.
 * Returns how many accounts were updated.
 */
export async function refreshStaleTikTokProfiles(
  ctx: WorkspaceContext,
  deps: ProfileDeps = defaultProfileDeps(ctx),
  now = new Date(),
): Promise<number> {
  const db = workspaceDb(ctx.workspaceId);
  const accounts = await db.socialAccount.findMany({
    where: { platform: "TIKTOK", status: "ACTIVE" },
    select: { id: true, avatarUrl: true, profileRefreshedAt: true },
  });
  const results = await Promise.all(
    accounts
      .filter((a) => profileIsStale(a, now))
      .map(async (a) => {
        try {
          const token = await deps.accessToken(a.id);
          if (!token) return false;
          const user = await deps.userInfo(token);
          await db.socialAccount.update({
            where: { id: a.id },
            data: {
              ...(user.displayName ? { displayName: user.displayName } : {}),
              avatarUrl: user.avatarUrl ?? null,
              profileRefreshedAt: now,
            },
          });
          return true;
        } catch (e) {
          console.warn("tiktok profile refresh failed", {
            workspaceId: ctx.workspaceId,
            accountId: a.id,
            code: isPlatformError(e) ? (e.platformCode ?? e.type) : "error",
          });
          return false;
        }
      }),
  );
  return results.filter(Boolean).length;
}

/** For page loads: refresh, but never hold the page longer than `ms`. */
export async function refreshStaleTikTokProfilesWithin(ctx: WorkspaceContext, ms = 3000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    refreshStaleTikTokProfiles(ctx),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}
