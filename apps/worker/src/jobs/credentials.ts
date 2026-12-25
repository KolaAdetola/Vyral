/**
 * A platform account's credentials for one job: decrypted at the moment of use, refreshed when
 * they are about to expire, and refreshed once more if the platform says the token is dead
 * (tokens can be revoked before they expire). Shared by the publish and metrics jobs.
 * Tokens are never logged (CLAUDE.md rule 2).
 */
import { PlatformError, toPlatformError, type AccountCredentials, type PlatformAdapter } from "@vywal/shared";

/** Refresh when the access token expires within this window. */
export const REFRESH_SKEW_MS = 60_000;

export interface StoredAccount {
  id: string;
  externalAccountId: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  tokenExpiresAt: Date | null;
}

export interface AccountStore {
  saveTokens(
    accountId: string,
    tokens: { encryptedAccessToken: string; encryptedRefreshToken?: string; tokenExpiresAt: Date },
  ): Promise<void>;
  markAccountExpired(accountId: string): Promise<void>;
}

export interface CredentialDeps {
  encrypt(plaintext: string): string;
  decrypt(stored: string): string;
  now(): Date;
}

/**
 * Decrypt a stored token, or fail with a code. A failure here almost always means this service's
 * TOKEN_ENCRYPTION_KEY differs from the web app's. The cause is kept off the error's message.
 */
function decryptStored(deps: CredentialDeps, stored: string): string {
  try {
    return deps.decrypt(stored);
  } catch (cause) {
    throw new PlatformError("UNKNOWN", "Vywal couldn't read this account's saved connection. Reconnect the account and try again.", {
      platformCode: "token_decrypt_failed",
      cause,
    });
  }
}

export function accountSession(deps: CredentialDeps, store: AccountStore, adapter: PlatformAdapter, account: StoredAccount) {
  let credentials: AccountCredentials = {
    socialAccountId: account.id,
    externalAccountId: account.externalAccountId,
    accessToken: decryptStored(deps, account.encryptedAccessToken),
    refreshToken: account.encryptedRefreshToken ? decryptStored(deps, account.encryptedRefreshToken) : undefined,
    expiresAt: account.tokenExpiresAt?.toISOString(),
  };
  let refreshed = false;

  async function refresh() {
    refreshed = true;
    try {
      const next = await adapter.refreshToken(credentials);
      await store.saveTokens(account.id, {
        encryptedAccessToken: deps.encrypt(next.accessToken),
        encryptedRefreshToken: next.refreshToken ? deps.encrypt(next.refreshToken) : undefined,
        tokenExpiresAt: new Date(next.expiresAt),
      });
      credentials = { ...credentials, ...next };
    } catch (e) {
      const err = toPlatformError(e);
      // Only a refused refresh means the user must reconnect.
      if (err.type === "AUTH_EXPIRED") await store.markAccountExpired(account.id);
      throw err;
    }
  }

  return {
    /** Refresh first if the access token is about to expire. */
    async ensureFresh() {
      const expiresAt = account.tokenExpiresAt?.getTime();
      if (expiresAt !== undefined && expiresAt - deps.now().getTime() < REFRESH_SKEW_MS) await refresh();
    },
    /** Run a platform call; on AUTH_EXPIRED refresh once and run it again. */
    async call<T>(fn: (c: AccountCredentials) => Promise<T>): Promise<T> {
      try {
        return await fn(credentials);
      } catch (e) {
        const err = toPlatformError(e);
        if (err.type !== "AUTH_EXPIRED" || refreshed || !credentials.refreshToken) throw err;
        await refresh();
        return fn(credentials);
      }
    },
  };
}
