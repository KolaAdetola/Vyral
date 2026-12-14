/**
 * TikTok connect / disconnect. The real and mock flows run the SAME code; only getTikTokApi()
 * differs (PLATFORM_DRIVER). Every tenant query goes through workspaceDb(ctx.workspaceId).
 * Tokens and the PKCE verifier are stored encrypted and never logged.
 */
import { decryptToken, encryptToken, workspaceDb } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import { codeChallenge, createCodeVerifier, createState, getTikTokApi, hashState, TIKTOK_SCOPES } from "@vywal/shared/server";
import { OAUTH_STATE_TTL_MS, validateOAuthState, type StateFailure } from "./oauth-state";
import type { WorkspaceContext } from "./permissions";

export class ConnectError extends Error {
  constructor(readonly code: StateFailure | "denied" | "exchange" | "config") {
    super(code);
    this.name = "ConnectError";
  }
}

/** Step 1: create and store the state (hash only) and PKCE verifier; return where to send the browser. */
export async function startTikTokConnect(ctx: WorkspaceContext, now = new Date()) {
  let api;
  try {
    api = getTikTokApi();
  } catch {
    throw new ConnectError("config");
  }
  const state = createState();
  const verifier = createCodeVerifier();
  const db = workspaceDb(ctx.workspaceId);
  // Tidy up this workspace's old attempts while we're here.
  await db.oAuthState.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86400_000) } } });
  await db.oAuthState.create({
    data: {
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      platform: "TIKTOK",
      stateHash: hashState(state),
      encryptedCodeVerifier: encryptToken(verifier),
      expiresAt: new Date(now.getTime() + OAUTH_STATE_TTL_MS),
    },
  });
  return { state, url: api.authorizeUrl({ state, codeChallenge: codeChallenge(verifier) }) };
}

/** Step 2 (callback): validate + consume the state, exchange the code, store the account. */
export async function completeTikTokConnect(
  ctx: WorkspaceContext,
  input: { code: string | null; state: string | null; cookieState: string | undefined; error: string | null },
  now = new Date(),
): Promise<string> {
  const db = workspaceDb(ctx.workspaceId);
  const record = input.state
    ? await db.oAuthState.findUnique({ where: { stateHash: hashState(input.state) } })
    : null;
  const check = validateOAuthState({
    queryState: input.state,
    cookieState: input.cookieState,
    record,
    ctx,
    platform: "TIKTOK",
    now,
  });
  if (!check.ok) throw new ConnectError(check.reason);

  // Single use, atomically: a replayed callback finds consumedAt already set.
  const consumed = await db.oAuthState.updateMany({
    where: { id: record!.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) throw new ConnectError("used");

  if (input.error || !input.code) throw new ConnectError("denied");

  const api = getTikTokApi();
  try {
    const tokens = await api.exchangeCode({ code: input.code, codeVerifier: decryptToken(record!.encryptedCodeVerifier) });
    const user = await api.userInfo(tokens.accessToken);
    const secret = {
      encryptedAccessToken: encryptToken(tokens.accessToken),
      encryptedRefreshToken: encryptToken(tokens.refreshToken),
      tokenExpiresAt: tokens.expiresAt,
      scopes: tokens.scope ? tokens.scope.split(",") : [...TIKTOK_SCOPES],
      status: "ACTIVE" as const,
      displayName: user.displayName || "TikTok account",
      avatarUrl: user.avatarUrl ?? null,
    };
    const account = await db.socialAccount.upsert({
      where: {
        workspaceId_platform_externalAccountId: {
          workspaceId: ctx.workspaceId,
          platform: "TIKTOK",
          externalAccountId: tokens.openId,
        },
      },
      update: secret,
      create: { workspaceId: ctx.workspaceId, platform: "TIKTOK", externalAccountId: tokens.openId, ...secret },
      select: { id: true },
    });
    return account.id;
  } catch (e) {
    console.warn("tiktok connect failed", { workspaceId: ctx.workspaceId, code: isPlatformError(e) ? e.platformCode : "error" });
    throw new ConnectError("exchange");
  }
}

/** Revoke (best effort; a no-op in mock), mark DISCONNECTED and delete the stored tokens. */
export async function disconnectAccount(ctx: WorkspaceContext, accountId: string): Promise<boolean> {
  const db = workspaceDb(ctx.workspaceId);
  const account = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!account) return false;
  if (account.platform === "TIKTOK" && account.encryptedAccessToken) {
    try {
      await getTikTokApi().revoke(decryptToken(account.encryptedAccessToken));
    } catch (e) {
      // Still disconnect locally; the token is deleted either way.
      console.warn("tiktok revoke failed", { accountId, code: isPlatformError(e) ? e.platformCode : "error" });
    }
  }
  await db.socialAccount.update({
    where: { id: accountId },
    data: { status: "DISCONNECTED", encryptedAccessToken: "", encryptedRefreshToken: null, tokenExpiresAt: null },
  });
  return true;
}
