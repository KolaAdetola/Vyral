/**
 * Disconnecting a connected account, for every platform. Every query goes through
 * workspaceDb(ctx.workspaceId), so another workspace's account id finds nothing.
 */
import { workspaceDb } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import { revokeAtPlatform } from "./account-deletion";
import type { WorkspaceContext } from "./permissions";

/** Revoke at the platform (best effort; a no-op in mock), mark DISCONNECTED and delete the stored tokens. */
export async function disconnectAccount(ctx: WorkspaceContext, accountId: string): Promise<boolean> {
  const db = workspaceDb(ctx.workspaceId);
  const account = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) return false;
  try {
    await revokeAtPlatform(account);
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
