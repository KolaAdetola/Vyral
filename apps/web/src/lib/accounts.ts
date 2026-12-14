/**
 * Disconnecting a connected account, for every platform. Every query goes through
 * workspaceDb(ctx.workspaceId), so another workspace's account id finds nothing.
 */
import { decryptToken, workspaceDb } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import { getTikTokApi, getYouTubeApi } from "@vywal/shared/server";
import type { WorkspaceContext } from "./permissions";

/** Revoke at the platform (best effort; a no-op in mock), mark DISCONNECTED and delete the stored tokens. */
export async function disconnectAccount(ctx: WorkspaceContext, accountId: string): Promise<boolean> {
  const db = workspaceDb(ctx.workspaceId);
  const account = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) return false;
  try {
    if (account.platform === "TIKTOK" && account.encryptedAccessToken) {
      await getTikTokApi().revoke(decryptToken(account.encryptedAccessToken));
    }
    if (account.platform === "YOUTUBE") {
      // Revoking the refresh token ends the whole grant, so prefer it.
      const stored = account.encryptedRefreshToken || account.encryptedAccessToken;
      if (stored) await getYouTubeApi().revoke(decryptToken(stored));
    }
  } catch (e) {
    // Still disconnect locally; the tokens are deleted either way.
    console.warn("revoke failed", {
      accountId,
      platform: account.platform,
      code: isPlatformError(e) ? e.platformCode : "error",
    });
  }
  await db.socialAccount.update({
    where: { id: accountId },
    data: { status: "DISCONNECTED", encryptedAccessToken: "", encryptedRefreshToken: null, tokenExpiresAt: null },
  });
  return true;
}
