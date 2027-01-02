/**
 * Deleting your Vywal account (PHASES.md step 6). Removes the user, every workspace where they are
 * the only member (and with it, by cascade, its connected accounts, videos, posts and stats), the
 * stored video files, and Vywal's access at YouTube and TikTok.
 *
 * In a workspace shared with others, the user only leaves: the workspace keeps its videos and posts,
 * now credited to its longest-standing admin. The last admin of a shared workspace can't leave
 * (there's no roles UI to hand over yet; invites come after the MVP).
 *
 * Order matters, so a failure part-way can simply be retried:
 * 1. hand over shared content, 2. revoke platform access, 3. collect file keys,
 * 4. delete the rows in one transaction, 5. delete the files (best effort, logged).
 */
import { decryptToken, prisma, workspaceDb, type Role } from "@vywal/db";
import { isPlatformError } from "@vywal/shared";
import { getStorage, getTikTokApi, getYouTubeApi } from "@vywal/shared/server";

export interface MemberInfo {
  userId: string;
  role: Role;
  joinedAt: Date;
}

export interface WorkspaceMembership {
  workspaceId: string;
  workspaceName: string;
  members: MemberInfo[];
}

export type DeletionPlan =
  | {
      ok: true;
      /** Workspaces where the user is the only member: deleted with everything in them. */
      deleteWorkspaces: { id: string; name: string }[];
      /** Shared workspaces the user leaves; their content is credited to `newOwnerId`. */
      leave: { workspaceId: string; newOwnerId: string }[];
    }
  | { ok: false; error: string };

/** Pure: decide what deleting `userId` does to each of their workspaces. */
export function planDeletion(userId: string, memberships: WorkspaceMembership[]): DeletionPlan {
  const deleteWorkspaces: { id: string; name: string }[] = [];
  const leave: { workspaceId: string; newOwnerId: string }[] = [];
  for (const m of memberships) {
    const others = m.members.filter((x) => x.userId !== userId);
    if (others.length === 0) {
      deleteWorkspaces.push({ id: m.workspaceId, name: m.workspaceName });
      continue;
    }
    const admins = others
      .filter((x) => x.role === "ADMIN")
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
    const heir = admins[0];
    if (!heir) {
      return {
        ok: false,
        error: `You're the only admin of “${m.workspaceName}”, which has other members. Contact us to hand it over before you delete your account.`,
      };
    }
    leave.push({ workspaceId: m.workspaceId, newOwnerId: heir.userId });
  }
  return { ok: true, deleteWorkspaces, leave };
}

/** What a connected account needs for revoking access. Tokens stay encrypted until the call. */
export interface StoredAccount {
  id: string;
  platform: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
}

export interface DeletionStore {
  findUser(userId: string): Promise<{ email: string } | null>;
  memberships(userId: string): Promise<WorkspaceMembership[]>;
  /** Scoped to `workspaceId`: credit the user's videos and posts to `toUserId`, drop their connect attempts. */
  handOver(workspaceId: string, fromUserId: string, toUserId: string): Promise<void>;
  /** Scoped to `workspaceId`. */
  connectedAccounts(workspaceId: string): Promise<StoredAccount[]>;
  /** Scoped to `workspaceId`: every stored file (videos and thumbnails). */
  fileKeys(workspaceId: string): Promise<string[]>;
  /** One transaction: the workspaces, the user and their sign-in tokens. */
  deleteRows(input: { userId: string; email: string; workspaceIds: string[] }): Promise<void>;
}

export interface DeletionDeps {
  store: DeletionStore;
  revoke(account: StoredAccount): Promise<void>;
  deleteFile(key: string): Promise<void>;
  log?: (message: string, detail: Record<string, unknown>) => void;
}

export type DeletionResult = { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

const normalise = (email: string) => email.trim().toLowerCase();

/** For the settings page: what deleting would do, without doing it. */
export async function previewDeletion(userId: string, store: DeletionStore = prismaDeletionStore) {
  return planDeletion(userId, await store.memberships(userId));
}

export async function deleteAccount(
  userId: string,
  confirmEmail: string,
  deps: DeletionDeps = defaultDeletionDeps(),
): Promise<DeletionResult> {
  const { store } = deps;
  const log = deps.log ?? ((message, detail) => console.warn(message, detail));
  const user = await store.findUser(userId);
  if (!user) return { ok: false, status: 404, error: "This account no longer exists." };
  if (normalise(confirmEmail) !== normalise(user.email)) {
    return { ok: false, status: 400, error: "Type your email exactly as shown to confirm." };
  }

  const plan = planDeletion(userId, await store.memberships(userId));
  if (!plan.ok) return { ok: false, status: 409, error: plan.error };

  for (const l of plan.leave) await store.handOver(l.workspaceId, userId, l.newOwnerId);

  const keys: string[] = [];
  for (const ws of plan.deleteWorkspaces) {
    for (const account of await store.connectedAccounts(ws.id)) {
      try {
        await deps.revoke(account);
      } catch (e) {
        // The tokens are deleted with the row either way; the user can also remove access on the platform.
        log("revoke failed during account deletion", {
          accountId: account.id,
          platform: account.platform,
          code: isPlatformError(e) ? e.platformCode : "error",
        });
      }
    }
    keys.push(...(await store.fileKeys(ws.id)));
  }

  await store.deleteRows({ userId, email: user.email, workspaceIds: plan.deleteWorkspaces.map((w) => w.id) });

  const results = await Promise.allSettled(keys.map((k) => deps.deleteFile(k)));
  const failed = keys.filter((_, i) => results[i]!.status === "rejected");
  // Keys hold only workspace and video ids, so they're safe to log for a manual clean-up.
  if (failed.length) log("file delete failed during account deletion", { count: failed.length, keys: failed });
  return { ok: true };
}

/** Revoke at the platform. A no-op in mock mode. Shared with disconnecting one account. */
export async function revokeAtPlatform(account: StoredAccount): Promise<void> {
  if (account.platform === "TIKTOK" && account.encryptedAccessToken) {
    await getTikTokApi().revoke(decryptToken(account.encryptedAccessToken));
  }
  if (account.platform === "YOUTUBE") {
    // Revoking the refresh token ends the whole grant, so prefer it.
    const stored = account.encryptedRefreshToken || account.encryptedAccessToken;
    if (stored) await getYouTubeApi().revoke(decryptToken(stored));
  }
}

/** Tenant tables go through workspaceDb; User, Workspace and Membership aren't tenant tables. */
export const prismaDeletionStore: DeletionStore = {
  findUser: (userId) => prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),

  async memberships(userId) {
    const rows = await prisma.membership.findMany({
      where: { userId },
      select: {
        workspace: {
          select: {
            id: true,
            name: true,
            memberships: { select: { userId: true, role: true, createdAt: true } },
          },
        },
      },
    });
    return rows.map(({ workspace: w }) => ({
      workspaceId: w.id,
      workspaceName: w.name,
      members: w.memberships.map((m) => ({ userId: m.userId, role: m.role, joinedAt: m.createdAt })),
    }));
  },

  async handOver(workspaceId, fromUserId, toUserId) {
    const db = workspaceDb(workspaceId);
    await db.video.updateMany({ where: { uploadedBy: fromUserId }, data: { uploadedBy: toUserId } });
    await db.post.updateMany({ where: { createdBy: fromUserId }, data: { createdBy: toUserId } });
    // OAuthState.userId has no foreign key, so the user delete wouldn't remove these.
    await db.oAuthState.deleteMany({ where: { userId: fromUserId } });
  },

  connectedAccounts: (workspaceId) =>
    workspaceDb(workspaceId).socialAccount.findMany({
      where: { status: { not: "DISCONNECTED" } },
      select: { id: true, platform: true, encryptedAccessToken: true, encryptedRefreshToken: true },
    }),

  async fileKeys(workspaceId) {
    const videos = await workspaceDb(workspaceId).video.findMany({ select: { r2Key: true, thumbnailKey: true } });
    return videos.flatMap((v) => [v.r2Key, v.thumbnailKey].filter((k): k is string => Boolean(k)));
  },

  async deleteRows({ userId, email, workspaceIds }) {
    // Deleting a workspace cascades to every tenant row in it; deleting the user cascades to
    // memberships, sign-in links, notifications and the invite they used. Their email also leaves
    // the waitlist and any invite still open for it.
    const address = email.trim().toLowerCase();
    await prisma.$transaction([
      prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } }),
      prisma.user.delete({ where: { id: userId } }),
      prisma.verificationToken.deleteMany({ where: { identifier: email } }),
      prisma.invite.deleteMany({ where: { email: address } }),
      prisma.waitlistEntry.deleteMany({ where: { email: address } }),
    ]);
  },
};

export function defaultDeletionDeps(): DeletionDeps {
  return {
    store: prismaDeletionStore,
    revoke: revokeAtPlatform,
    deleteFile: (key) => getStorage().delete(key),
  };
}
