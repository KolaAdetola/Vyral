/**
 * YouTube connect. This is the publishing permission, NOT Google sign-in (CLAUDE.md rule 3): its
 * own OAuth client, YouTube scopes only, stored in SocialAccount. The real and mock flows run the
 * SAME code; only getYouTubeApi() differs (PLATFORM_DRIVER). Every tenant query goes through
 * workspaceDb(ctx.workspaceId). Tokens and the PKCE verifier are stored encrypted and never logged.
 */
import { decryptToken, encryptToken, workspaceDb } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import {
  createCodeVerifier,
  createState,
  getYouTubeApi,
  hashState,
  hasUploadScope,
  s256Challenge,
  type YouTubeConnectApi,
} from "@vywal/shared/server";
import { ConnectError } from "./connect-error";
import { OAUTH_STATE_TTL_MS, validateOAuthState } from "./oauth-state";
import type { WorkspaceContext } from "./permissions";

function api(): YouTubeConnectApi {
  try {
    return getYouTubeApi();
  } catch {
    throw new ConnectError("config");
  }
}

/** Step 1: create and store the state (hash only) and PKCE verifier; return where to send the browser. */
export async function startYouTubeConnect(ctx: WorkspaceContext, now = new Date()) {
  const youtube = api();
  const state = createState();
  const verifier = createCodeVerifier();
  const db = workspaceDb(ctx.workspaceId);
  await db.oAuthState.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86400_000) } } });
  await db.oAuthState.create({
    data: {
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      platform: "YOUTUBE",
      stateHash: hashState(state),
      encryptedCodeVerifier: encryptToken(verifier),
      expiresAt: new Date(now.getTime() + OAUTH_STATE_TTL_MS),
    },
  });
  return { state, url: youtube.authorizeUrl({ state, codeChallenge: s256Challenge(verifier) }) };
}

/** Best effort: drop a grant we're not going to keep. */
async function revokeQuietly(youtube: YouTubeConnectApi, token: string) {
  try {
    await youtube.revoke(token);
  } catch {
    // Nothing is stored, so there is nothing left to clean up on our side.
  }
}

/** Step 2 (callback): validate + consume the state, exchange the code, store the channel. */
export async function completeYouTubeConnect(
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
    platform: "YOUTUBE",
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

  const youtube = api();
  try {
    const tokens = await youtube.exchangeCode({ code: input.code, codeVerifier: decryptToken(record!.encryptedCodeVerifier) });
    const grant = tokens.refreshToken ?? tokens.accessToken;
    // Google's consent screen lets people untick scopes; without upload we can't publish.
    if (!hasUploadScope(tokens.scope)) {
      await revokeQuietly(youtube, grant);
      throw new ConnectError("scope");
    }
    const channel = await youtube.channel(tokens.accessToken);
    if (!channel) {
      await revokeQuietly(youtube, grant);
      throw new ConnectError("no_channel");
    }
    const secret = {
      encryptedAccessToken: encryptToken(tokens.accessToken),
      tokenExpiresAt: tokens.expiresAt,
      scopes: tokens.scope.split(/\s+/).filter(Boolean),
      status: "ACTIVE" as const,
      displayName: channel.title,
      avatarUrl: channel.avatarUrl ?? null,
    };
    const refresh = tokens.refreshToken ? { encryptedRefreshToken: encryptToken(tokens.refreshToken) } : {};
    const account = await db.socialAccount.upsert({
      where: {
        workspaceId_platform_externalAccountId: {
          workspaceId: ctx.workspaceId,
          platform: "YOUTUBE",
          externalAccountId: channel.channelId,
        },
      },
      // On reconnect, keep the stored refresh token if Google didn't send a new one.
      update: { ...secret, ...refresh },
      create: {
        workspaceId: ctx.workspaceId,
        platform: "YOUTUBE",
        externalAccountId: channel.channelId,
        encryptedRefreshToken: null,
        ...secret,
        ...refresh,
      },
      select: { id: true },
    });
    return account.id;
  } catch (e) {
    if (e instanceof ConnectError) throw e;
    console.warn("youtube connect failed", { workspaceId: ctx.workspaceId, code: isPlatformError(e) ? e.platformCode : "error" });
    throw new ConnectError("exchange");
  }
}
