import { describe, expect, it } from "vitest";
import { validateOAuthState, type StoredOAuthState } from "../oauth-state";

const now = new Date("2026-12-14T12:00:00Z");
const ctx = { userId: "user_a", workspaceId: "ws_a" };
const record: StoredOAuthState = {
  id: "st1",
  workspaceId: "ws_a",
  userId: "user_a",
  platform: "TIKTOK",
  expiresAt: new Date(now.getTime() + 60_000),
  consumedAt: null,
};
const base = { queryState: "abc", cookieState: "abc", record, ctx, platform: "TIKTOK", now };

describe("validateOAuthState", () => {
  it("accepts a matching, fresh, unused state for the same user and workspace", () => {
    expect(validateOAuthState(base)).toEqual({ ok: true });
  });

  it.each([
    ["missing", { queryState: null }],
    ["missing", { cookieState: undefined }],
    ["cookie_mismatch", { cookieState: "abd" }],
    ["cookie_mismatch", { cookieState: "abcd" }],
    ["unknown", { record: null }],
    ["wrong_platform", { platform: "YOUTUBE" }],
    ["wrong_workspace", { ctx: { userId: "user_a", workspaceId: "ws_b" } }],
    ["wrong_user", { ctx: { userId: "user_b", workspaceId: "ws_a" } }],
    ["used", { record: { ...record, consumedAt: new Date(now.getTime() - 1000) } }],
    ["expired", { record: { ...record, expiresAt: now } }],
  ] as const)("rejects: %s", (reason, override) => {
    expect(validateOAuthState({ ...base, ...override })).toEqual({ ok: false, reason });
  });
});
