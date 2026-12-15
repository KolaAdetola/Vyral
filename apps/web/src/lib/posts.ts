/**
 * Create a post from the composer: validate (shared Zod schemas), re-check each TikTok creator's
 * current settings on the server, create Post + one PostTarget per account, enqueue one job per
 * target (CLAUDE.md rule 5). Nothing reaches a platform or the queue before this runs, i.e. before
 * the user clicks Publish.
 *
 * Everything is scoped to ctx.workspaceId: a video or account from another workspace is simply
 * "not found". Dependencies are injected so the isolation rules are unit-tested.
 */
import { workspaceDb, type Prisma } from "@vywal/db";
import {
  PLAN_LIMIT_ERROR,
  PUBLISH_JOB_OPTIONS,
  QUEUES,
  billingEnabled,
  canPublish,
  createPostSchema,
  postsUsedThisMonth,
  isPlatformError,
  tiktokOptionsSchema,
  youtubeOptionsSchema,
  type CreatorInfo,
  type PublishDecision,
  type PublishJobData,
  type WorkspaceUsage,
} from "@vywal/shared";
import { getTikTokApi } from "@vywal/shared/server";
import { hasRole, type WorkspaceContext } from "./permissions";
import { getQueue } from "./queue";
import { freshTikTokCredentials } from "./tiktok-session";

interface StoredTarget {
  id: string;
  idempotencyKey: string;
  status: string;
}

interface NewTarget {
  socialAccountId: string;
  captionOverride?: string;
  titleOverride?: string;
  platformOptions: Record<string, unknown>;
}

const PLATFORM_NAME: Record<string, string> = { YOUTUBE: "YouTube", TIKTOK: "TikTok", INSTAGRAM: "Instagram" };

export interface PostStore {
  findPostByRequestId(requestId: string): Promise<{ id: string; targets: StoredTarget[] } | null>;
  findReadyVideo(videoId: string): Promise<{ id: string; durationSec: number | null } | null>;
  findAccount(accountId: string): Promise<{ id: string; platform: string; status: string } | null>;
  /**
   * Creates the post only if `decide` (canPublish) allows it, against usage read inside the same
   * transaction, with the workspace row locked so two publishes can't both take the last post.
   * Spends one credit when the decision says so.
   */
  createPost(
    data: {
      videoId: string;
      createdBy: string;
      clientRequestId: string;
      sharedTitle?: string;
      sharedCaption: string;
      targets: NewTarget[];
    },
    decide: (usage: WorkspaceUsage) => PublishDecision,
  ): Promise<{ id: string; targets: StoredTarget[] } | { blocked: string }>;
}

export interface PostDeps {
  store: PostStore;
  /** Fresh creator_info for a TikTok account (never cached). */
  creatorInfo(accountId: string): Promise<CreatorInfo>;
  enqueue(target: StoredTarget): Promise<void>;
  /** Defaults to BILLING_ENABLED from env. */
  billingEnabled?: boolean;
}

export type CreatePostResult =
  | { ok: true; created: boolean; postId: string; targets: StoredTarget[] }
  | { ok: false; status: number; error: string; errorType?: string };

const fail = (status: number, error: string, errorType?: string): CreatePostResult => ({ ok: false, status, error, errorType });

export async function createPost(ctx: WorkspaceContext, body: unknown, deps: PostDeps): Promise<CreatePostResult> {
  if (!hasRole(ctx, "EDITOR")) return fail(403, "You don't have permission to publish in this workspace.");
  const parsed = createPostSchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const input = parsed.data;

  // Same Publish click again (double tap, retried request): return the same post.
  const existing = await deps.store.findPostByRequestId(input.requestId);
  if (existing) {
    for (const t of existing.targets) if (t.status === "QUEUED") await deps.enqueue(t);
    return { ok: true, created: false, postId: existing.id, targets: existing.targets };
  }

  const video = await deps.store.findReadyVideo(input.videoId);
  if (!video) return fail(404, "That video isn't available. Upload it again.");

  const targets: NewTarget[] = [];
  for (const t of input.targets) {
    if (t.platform !== "TIKTOK" && t.platform !== "YOUTUBE") return fail(400, "Instagram isn't available yet.");
    const name = PLATFORM_NAME[t.platform];
    const account = await deps.store.findAccount(t.socialAccountId);
    if (!account || account.platform !== t.platform) return fail(404, "That account isn't connected to this workspace.");
    if (account.status !== "ACTIVE") return fail(409, `Reconnect this ${name} account first.`, "AUTH_EXPIRED");

    if (t.platform === "YOUTUBE") {
      targets.push({
        socialAccountId: account.id,
        captionOverride: t.captionOverride,
        titleOverride: t.titleOverride?.trim() || undefined,
        platformOptions: youtubeOptionsSchema.parse(t.platformOptions ?? {}),
      });
      continue;
    }

    const options = tiktokOptionsSchema.parse(t.platformOptions ?? {});
    // TikTok's rules: the creator's settings can change at any time, so check them again now.
    let creator: CreatorInfo;
    try {
      creator = await deps.creatorInfo(account.id);
    } catch (e) {
      if (isPlatformError(e)) return fail(e.type === "AUTH_EXPIRED" ? 409 : 502, e.message, e.type);
      throw e;
    }
    if (!creator.canPostNow) return fail(409, "This TikTok account can't post right now. Try again later.", "RATE_LIMITED");
    if (!creator.privacyLevelOptions.includes(options.privacyLevel)) {
      return fail(400, "That privacy option isn't available for this TikTok account. Choose another.");
    }
    if (creator.maxVideoDurationSec > 0 && (video.durationSec ?? 0) > creator.maxVideoDurationSec) {
      return fail(400, `This TikTok account can post videos up to ${creator.maxVideoDurationSec} seconds.`);
    }
    // Store only the validated, normalized options; ticked-but-disabled interactions stay off.
    targets.push({
      socialAccountId: account.id,
      captionOverride: t.captionOverride,
      platformOptions: {
        ...options,
        allowComment: options.allowComment && !creator.commentDisabled,
        allowDuet: options.allowDuet && !creator.duetDisabled,
        allowStitch: options.allowStitch && !creator.stitchDisabled,
      },
    });
  }

  // Plan limits (packages/shared/src/plans.ts). Checked here on the server, never trusted from the client.
  const billing = deps.billingEnabled ?? billingEnabled();
  let post: { id: string; targets: StoredTarget[] };
  let created = true;
  try {
    const result = await deps.store.createPost(
      {
        videoId: video.id,
        createdBy: ctx.userId,
        clientRequestId: input.requestId,
        sharedTitle: input.sharedTitle?.trim() || undefined,
        sharedCaption: input.sharedCaption ?? "",
        targets,
      },
      (usage) => canPublish(usage, { billingEnabled: billing }),
    );
    if ("blocked" in result) return fail(402, result.blocked, PLAN_LIMIT_ERROR);
    post = result;
  } catch (e) {
    // Two identical requests raced: the other one created it.
    // P2002: unique constraint (workspaceId, clientRequestId). Checked by code, not instanceof, so the
    // Prisma runtime isn't pulled through @vywal/db's `export *`.
    if ((e as { code?: unknown } | null)?.code === "P2002") {
      const again = await deps.store.findPostByRequestId(input.requestId);
      if (!again) throw e;
      post = again;
      created = false;
    } else {
      throw e;
    }
  }
  // One job per target; the singletonKey makes a duplicate enqueue a no-op.
  for (const t of post.targets) if (t.status === "QUEUED") await deps.enqueue(t);
  return { ok: true, created, postId: post.id, targets: post.targets };
}

const TARGET_FIELDS = { id: true, idempotencyKey: true, status: true } as const;

export function prismaPostStore(ctx: WorkspaceContext): PostStore {
  const db = workspaceDb(ctx.workspaceId);
  return {
    findPostByRequestId: (requestId) =>
      db.post.findFirst({ where: { clientRequestId: requestId }, select: { id: true, targets: { select: TARGET_FIELDS } } }),
    findReadyVideo: (videoId) => db.video.findFirst({ where: { id: videoId, status: "READY" }, select: { id: true, durationSec: true } }),
    findAccount: (accountId) => db.socialAccount.findFirst({ where: { id: accountId }, select: { id: true, platform: true, status: true } }),
    createPost: (data, decide) =>
      db.$transaction(async (tx) => {
        // Workspace isn't a tenant table; the id comes from the verified context. The no-op update
        // takes a row lock until commit, so concurrent publishes in one workspace run one at a time.
        const ws = await tx.workspace.update({
          where: { id: ctx.workspaceId },
          data: { creditBalance: { increment: 0 } },
          select: { plan: true, creditBalance: true },
        });
        const decision = decide({
          plan: ws.plan,
          creditBalance: ws.creditBalance,
          postsUsedThisMonth: await postsUsedThisMonth(tx),
        });
        if (!decision.ok) return { blocked: decision.reason };
        if (decision.charge === "credit") {
          await tx.workspace.update({ where: { id: ctx.workspaceId }, data: { creditBalance: { decrement: 1 } } });
        }
        return tx.post.create({
          data: {
            workspaceId: ctx.workspaceId,
            videoId: data.videoId,
            createdBy: data.createdBy,
            clientRequestId: data.clientRequestId,
            sharedTitle: data.sharedTitle,
            sharedCaption: data.sharedCaption,
            paidWithCredit: decision.charge === "credit",
            targets: {
              create: data.targets.map((t) => ({
                workspaceId: ctx.workspaceId,
                socialAccountId: t.socialAccountId,
                captionOverride: t.captionOverride,
                titleOverride: t.titleOverride,
                platformOptions: t.platformOptions as Prisma.InputJsonValue,
              })),
            },
          },
          select: { id: true, targets: { select: TARGET_FIELDS } },
        });
      }),
  };
}

export function defaultPostDeps(ctx: WorkspaceContext): PostDeps {
  return {
    store: prismaPostStore(ctx),
    async creatorInfo(accountId) {
      const creds = await freshTikTokCredentials(ctx, accountId);
      if (!creds) throw new Error("account vanished");
      return getTikTokApi().creatorInfo(creds.accessToken);
    },
    async enqueue(target) {
      await getQueue().enqueue<PublishJobData>(
        QUEUES.publish,
        { postTargetId: target.id, workspaceId: ctx.workspaceId },
        { ...PUBLISH_JOB_OPTIONS, singletonKey: target.idempotencyKey },
      );
    },
  };
}

/** Status for the composer's polling. Workspace-scoped; no tokens, no platform bodies. */
export async function getPostStatus(ctx: WorkspaceContext, postId: string) {
  return workspaceDb(ctx.workspaceId).post.findFirst({
    where: { id: postId },
    select: {
      id: true,
      targets: {
        select: {
          id: true,
          status: true,
          platformStatus: true,
          errorType: true,
          errorMessage: true,
          externalPostUrl: true,
          attempts: true,
          socialAccount: { select: { id: true, platform: true, displayName: true } },
        },
      },
    },
  });
}
