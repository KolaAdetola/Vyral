/**
 * Everything the publish job reads or writes, behind a narrow interface so the handler can be
 * tested with fakes. The real implementation goes through workspaceDb(), so every query is scoped
 * to the job's workspace (CLAUDE.md rule 1).
 */
import { workspaceDb, type PlatformErrorType, type PostTargetStatus } from "@vywal/db";
import { postsUsedThisMonth, type PublishStage } from "@vywal/shared";
import type { AccountStore } from "./credentials";

export interface PublishTargetRecord {
  id: string;
  status: PostTargetStatus;
  attempts: number;
  idempotencyKey: string;
  externalPostId: string | null;
  title: string | undefined;
  caption: string;
  platformOptions: Record<string, unknown> | undefined;
  video: { r2Key: string; mimeType: string; sizeBytes: number; durationSec: number };
  /** The video was deleted from the library: its file is gone, so there's nothing to post. */
  videoDeleted?: boolean;
  account: {
    id: string;
    platform: "YOUTUBE" | "TIKTOK" | "INSTAGRAM";
    status: "ACTIVE" | "EXPIRED" | "REVOKED" | "DISCONNECTED";
    externalAccountId: string;
    encryptedAccessToken: string;
    encryptedRefreshToken: string | null;
    tokenExpiresAt: Date | null;
  };
}

export interface PublishStore extends AccountStore {
  /** Null when the target doesn't exist in this workspace. */
  loadTarget(postTargetId: string): Promise<PublishTargetRecord | null>;
  /**
   * What the plan check needs, judged as of when the post was made: the workspace's plan, whether a
   * credit paid for the post, and how many allowance posts came before it that month. Null if not found.
   */
  planCheck(postTargetId: string): Promise<{ plan: string; paidWithCredit: boolean; postsUsedBefore: number } | null>;
  markPosting(postTargetId: string): Promise<void>;
  /** Detail while POSTING. `externalPostId` is saved as soon as the platform has the whole upload. */
  setProgress(postTargetId: string, stage: PublishStage, externalPostId?: string): Promise<void>;
  markPublished(postTargetId: string, externalPostId: string, externalPostUrl?: string): Promise<void>;
  markError(
    postTargetId: string,
    status: Extract<PostTargetStatus, "QUEUED" | "FAILED">,
    errorType: PlatformErrorType,
    errorMessage: string,
    /** The platform's error code (PlatformError.platformCode), or null. Never a token. */
    errorCode: string | null,
  ): Promise<void>;
}

export function prismaPublishStore(workspaceId: string): PublishStore {
  const db = workspaceDb(workspaceId);
  return {
    async loadTarget(postTargetId) {
      const t = await db.postTarget.findFirst({
        where: { id: postTargetId },
        include: { post: { include: { video: true } }, socialAccount: true },
      });
      // Defence in depth: related rows must belong to the same workspace as the target.
      if (
        !t ||
        t.post.workspaceId !== workspaceId ||
        t.post.video.workspaceId !== workspaceId ||
        t.socialAccount.workspaceId !== workspaceId
      ) {
        return null;
      }
      return {
        id: t.id,
        status: t.status,
        attempts: t.attempts,
        idempotencyKey: t.idempotencyKey,
        externalPostId: t.externalPostId,
        title: t.titleOverride ?? t.post.sharedTitle ?? undefined,
        caption: t.captionOverride ?? t.post.sharedCaption ?? "",
        platformOptions: (t.platformOptions as Record<string, unknown> | null) ?? undefined,
        video: {
          r2Key: t.post.video.r2Key,
          mimeType: t.post.video.mimeType,
          sizeBytes: Number(t.post.video.sizeBytes ?? 0),
          durationSec: t.post.video.durationSec ?? 0,
        },
        videoDeleted: t.post.video.status === "DELETED",
        account: {
          id: t.socialAccount.id,
          platform: t.socialAccount.platform,
          status: t.socialAccount.status,
          externalAccountId: t.socialAccount.externalAccountId,
          encryptedAccessToken: t.socialAccount.encryptedAccessToken,
          encryptedRefreshToken: t.socialAccount.encryptedRefreshToken,
          tokenExpiresAt: t.socialAccount.tokenExpiresAt,
        },
      };
    },
    async planCheck(postTargetId) {
      const t = await db.postTarget.findFirst({
        where: { id: postTargetId },
        select: { post: { select: { createdAt: true, paidWithCredit: true } } },
      });
      if (!t) return null;
      // Workspace isn't a tenant table; the id is the job's own workspace.
      const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { plan: true } });
      const at = t.post.createdAt;
      return {
        plan: ws?.plan ?? "FREE",
        paidWithCredit: t.post.paidWithCredit,
        postsUsedBefore: await postsUsedThisMonth(db, at, at),
      };
    },
    async markPosting(postTargetId) {
      await db.postTarget.update({
        where: { id: postTargetId },
        data: { status: "POSTING", platformStatus: null, attempts: { increment: 1 }, errorType: null, errorMessage: null, errorCode: null },
      });
    },
    async setProgress(postTargetId, stage, externalPostId) {
      await db.postTarget.update({
        where: { id: postTargetId },
        data: { platformStatus: stage, ...(externalPostId ? { externalPostId } : {}) },
      });
    },
    async markPublished(postTargetId, externalPostId, externalPostUrl) {
      await db.postTarget.update({
        where: { id: postTargetId },
        data: { status: "PUBLISHED", platformStatus: null, externalPostId, externalPostUrl, publishedAt: new Date() },
      });
    },
    async markError(postTargetId, status, errorType, errorMessage, errorCode) {
      await db.postTarget.update({
        where: { id: postTargetId },
        data: { status, platformStatus: null, errorType, errorMessage, errorCode },
      });
    },
    async saveTokens(accountId, tokens) {
      await db.socialAccount.update({ where: { id: accountId }, data: { ...tokens, status: "ACTIVE" } });
    },
    async markAccountExpired(accountId) {
      await db.socialAccount.update({ where: { id: accountId }, data: { status: "EXPIRED" } });
    },
  };
}
