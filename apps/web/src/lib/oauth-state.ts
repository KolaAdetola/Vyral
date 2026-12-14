/**
 * OAuth `state` checks for connecting a platform account. Pure (no Next, no DB) so every rule is
 * unit-tested. The state must:
 *  - match the HttpOnly cookie set on THIS browser when the flow started (login CSRF);
 *  - exist server-side (we store only its hash), for the same platform;
 *  - belong to the same signed-in user and workspace that started it (workspace isolation);
 *  - be unexpired and unused (single use; the DB consume is also atomic).
 */
import { timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_TTL_MS = 10 * 60_000;
export const TIKTOK_STATE_COOKIE = "vywal_tiktok_oauth";
export const YOUTUBE_STATE_COOKIE = "vywal_youtube_oauth";

export interface StoredOAuthState {
  id: string;
  workspaceId: string;
  userId: string;
  platform: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

export type StateFailure =
  | "missing"
  | "cookie_mismatch"
  | "unknown"
  | "wrong_platform"
  | "wrong_user"
  | "wrong_workspace"
  | "expired"
  | "used";

export type StateCheck = { ok: true } | { ok: false; reason: StateFailure };

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function validateOAuthState(input: {
  queryState: string | null | undefined;
  cookieState: string | null | undefined;
  /** The row found by hash(queryState), or null. */
  record: StoredOAuthState | null;
  ctx: { userId: string; workspaceId: string };
  platform: string;
  now: Date;
}): StateCheck {
  const { queryState, cookieState, record, ctx } = input;
  if (!queryState || !cookieState) return { ok: false, reason: "missing" };
  if (!sameString(queryState, cookieState)) return { ok: false, reason: "cookie_mismatch" };
  if (!record) return { ok: false, reason: "unknown" };
  if (record.platform !== input.platform) return { ok: false, reason: "wrong_platform" };
  if (record.workspaceId !== ctx.workspaceId) return { ok: false, reason: "wrong_workspace" };
  if (record.userId !== ctx.userId) return { ok: false, reason: "wrong_user" };
  if (record.consumedAt) return { ok: false, reason: "used" };
  if (record.expiresAt.getTime() <= input.now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true };
}
