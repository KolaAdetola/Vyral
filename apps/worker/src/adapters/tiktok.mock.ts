/**
 * Mock TikTok adapter (PLATFORM_DRIVER=mock; createAdapters() refuses it in production).
 * Walks through the same stages as the real one, UPLOADING then PROCESSING (about 1.5 s each), so
 * the composer's status display can be seen, and honours the caption tags in mock-tags.ts:
 * [fail:auth] and [fail:rate] fail before the upload (as creator_info would); [fail:media] and
 * [fail:down] fail while TikTok "processes".
 */
import { randomUUID } from "node:crypto";
import type { PlatformAdapter } from "@vywal/shared";
import { MOCK_CREATOR_INFO } from "@vywal/shared/server";
import { createMockAdapter, type MockAdapterOptions } from "./mock";
import { attemptCounter, hasSlowTag, mockFailure, parseFailTag, SLOW_TAG_MS } from "./mock-tags";

export const MOCK_STAGE_MS = 1_500;

export function createTikTokMockAdapter(opts: MockAdapterOptions & { stageMs?: number } = {}): PlatformAdapter {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const stageMs = opts.stageMs ?? MOCK_STAGE_MS;
  const nextAttempt = attemptCounter();
  const base = createMockAdapter("TIKTOK", opts);

  return {
    ...base,

    async publish({ target, onProgress, resumeExternalId }) {
      const caption = `${target.title ?? ""} ${target.caption}`;
      if (hasSlowTag(caption)) await sleep(SLOW_TAG_MS);
      const attempt = nextAttempt(target.idempotencyKey);
      const fail = parseFailTag(caption);
      const failing = fail && attempt <= fail.times ? fail.type : null;

      if (failing === "AUTH_EXPIRED" || failing === "RATE_LIMITED") throw mockFailure(failing);

      let publishId = resumeExternalId;
      if (!publishId) {
        await onProgress?.("UPLOADING");
        await sleep(stageMs);
        publishId = `v_pub_mock_${target.idempotencyKey}`;
      }
      await onProgress?.("PROCESSING", { externalPostId: publishId });
      await sleep(stageMs);
      if (failing) throw mockFailure(failing);

      const postId = `mock_${target.idempotencyKey}`;
      return { externalPostId: postId, externalPostUrl: `https://www.tiktok.com/@mock_creator/video/${postId}` };
    },

    async refreshToken() {
      // Like TikTok: a new access token AND a rotated refresh token.
      return {
        accessToken: `mock_access_${randomUUID()}`,
        refreshToken: `mock_refresh_${randomUUID()}`,
        expiresAt: new Date(now() + 2 * 3600_000).toISOString(),
      };
    },

    async getCreatorInfo() {
      return { ...MOCK_CREATOR_INFO };
    },
  };
}
