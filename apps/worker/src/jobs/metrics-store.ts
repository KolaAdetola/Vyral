/**
 * What the metrics job reads and writes, behind a narrow interface so the handler is tested with
 * fakes. The real one goes through workspaceDb(), so every query is scoped to the job's workspace
 * (CLAUDE.md rule 1). Metrics are only ever inserted, never updated (rule 9).
 */
import { workspaceDb, type PostTargetStatus } from "@vywal/db";
import type { Metrics } from "@vywal/shared";
import type { AccountStore, StoredAccount } from "./credentials";

export interface MetricsTargetRecord {
  id: string;
  status: PostTargetStatus;
  externalPostId: string | null;
  publishedAt: Date | null;
  account: StoredAccount & {
    platform: "YOUTUBE" | "TIKTOK" | "INSTAGRAM";
    status: "ACTIVE" | "EXPIRED" | "REVOKED" | "DISCONNECTED";
  };
}

export interface MetricsStore extends AccountStore {
  /** Null when the target doesn't exist in this workspace. */
  loadTarget(postTargetId: string): Promise<MetricsTargetRecord | null>;
  /** A new snapshot row. Never an update. */
  insertMetric(postTargetId: string, metrics: Metrics, fetchedAt: Date): Promise<void>;
}

export function prismaMetricsStore(workspaceId: string): MetricsStore {
  const db = workspaceDb(workspaceId);
  return {
    async loadTarget(postTargetId) {
      const t = await db.postTarget.findFirst({ where: { id: postTargetId }, include: { socialAccount: true } });
      // Defence in depth: the account must belong to the same workspace as the target.
      if (!t || t.socialAccount.workspaceId !== workspaceId) return null;
      const a = t.socialAccount;
      return {
        id: t.id,
        status: t.status,
        externalPostId: t.externalPostId,
        publishedAt: t.publishedAt,
        account: {
          id: a.id,
          platform: a.platform,
          status: a.status,
          externalAccountId: a.externalAccountId,
          encryptedAccessToken: a.encryptedAccessToken,
          encryptedRefreshToken: a.encryptedRefreshToken,
          tokenExpiresAt: a.tokenExpiresAt,
        },
      };
    },
    async insertMetric(postTargetId, m, fetchedAt) {
      await db.metric.create({
        data: {
          workspaceId,
          postTargetId,
          fetchedAt,
          views: clampInt(m.views),
          likes: clampInt(m.likes),
          comments: clampInt(m.comments),
          shares: clampInt(m.shares),
        },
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

/** The columns are 32-bit ints; a viral video can't break the insert. */
const clampInt = (n: number) => Math.max(0, Math.min(2_147_483_647, Math.floor(Number.isFinite(n) ? n : 0)));
