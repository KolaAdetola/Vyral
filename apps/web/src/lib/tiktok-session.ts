/**
 * A usable TikTok access token for one account, for web-side calls (creator_info). Access tokens
 * last about 2 hours, so refresh when within 5 minutes of expiry, and store the ROTATED refresh
 * token. If TikTok refuses, mark the account EXPIRED so the UI shows Reconnect.
 */
import { decryptToken, encryptToken, workspaceDb } from "@vywal/db";
import { isPlatformError, PlatformError } from "@vywal/shared";
import { getTikTokApi } from "@vywal/shared/server";
import type { WorkspaceContext } from "./permissions";

export const REFRESH_MARGIN_MS = 5 * 60_000;

const reconnect = () =>
  new PlatformError("AUTH_EXPIRED", "Your TikTok connection has expired. Reconnect TikTok and try again.");

export async function freshTikTokCredentials(ctx: WorkspaceContext, accountId: string, now = new Date()) {
  const db = workspaceDb(ctx.workspaceId);
  const account = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!account || account.platform !== "TIKTOK") return null;
  if (account.status !== "ACTIVE" || !account.encryptedAccessToken) throw reconnect();

  const fresh = account.tokenExpiresAt && account.tokenExpiresAt.getTime() - now.getTime() > REFRESH_MARGIN_MS;
  if (fresh) return { account, accessToken: decryptToken(account.encryptedAccessToken) };

  if (!account.encryptedRefreshToken) {
    await db.socialAccount.update({ where: { id: accountId }, data: { status: "EXPIRED" } });
    throw reconnect();
  }
  try {
    const tokens = await getTikTokApi().refresh(decryptToken(account.encryptedRefreshToken));
    await db.socialAccount.update({
      where: { id: accountId },
      data: {
        encryptedAccessToken: encryptToken(tokens.accessToken),
        encryptedRefreshToken: encryptToken(tokens.refreshToken),
        tokenExpiresAt: tokens.expiresAt,
      },
    });
    return { account, accessToken: tokens.accessToken };
  } catch (e) {
    if (isPlatformError(e) && e.type === "AUTH_EXPIRED") {
      await db.socialAccount.update({ where: { id: accountId }, data: { status: "EXPIRED" } });
    }
    throw e;
  }
}
