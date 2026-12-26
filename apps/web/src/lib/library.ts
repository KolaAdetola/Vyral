/**
 * The video library (design/source/app.dc.html "Library"): the workspace's videos with a title,
 * thumbnail and status, and deleting one. Every query goes through workspaceDb, so another
 * workspace's video id is "not found".
 *
 * Deleting removes the video file and its thumbnail from storage and marks the row DELETED. The
 * row stays, because past posts still point to it; posts already on YouTube or TikTok stay live.
 */
import { workspaceDb, type VideoStatus } from "@vywal/db";
import { libraryItem, type LibraryItem } from "./library-view";
import { getStorage, type ObjectStorage } from "@vywal/shared/server";
import { hasRole, type WorkspaceContext } from "./permissions";

export { libraryItem, matchesSearch, stripExtension, type LibraryItem, type LibraryRow, type LibraryStatus } from "./library-view";

export const LIBRARY_LIMIT = 100;

export async function listLibrary(ctx: WorkspaceContext): Promise<LibraryItem[]> {
  const rows = await workspaceDb(ctx.workspaceId).video.findMany({
    where: { status: { not: "DELETED" } },
    orderBy: { createdAt: "desc" },
    take: LIBRARY_LIMIT,
    select: {
      id: true,
      status: true,
      fileName: true,
      durationSec: true,
      sizeBytes: true,
      createdAt: true,
      thumbnailKey: true,
      // Posts removed from Vywal don't name the video or mark it posted.
      posts: { where: { archivedAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { sharedTitle: true } },
      _count: { select: { posts: { where: { archivedAt: null, targets: { some: { status: "PUBLISHED" } } } } } },
    },
  });
  return rows.map((r) =>
    libraryItem({
      id: r.id,
      status: r.status,
      fileName: r.fileName,
      durationSec: r.durationSec,
      sizeBytes: r.sizeBytes,
      createdAt: r.createdAt,
      thumbnailKey: r.thumbnailKey,
      latestTitle: r.posts[0]?.sharedTitle ?? null,
      posted: r._count.posts > 0,
    }),
  );
}

// ── Deleting ─────────────────────────────────────────────────────────────────

export interface DeleteVideoStore {
  find(id: string): Promise<{
    id: string;
    status: VideoStatus;
    r2Key: string;
    thumbnailKey: string | null;
    uploadId: string | null;
  } | null>;
  /** Targets of this video's posts that are still queued or posting. */
  activeTargets(id: string): Promise<number>;
  markDeleted(id: string): Promise<void>;
}

export interface DeleteVideoDeps {
  store: DeleteVideoStore;
  storage: Pick<ObjectStorage, "delete" | "abortMultipart">;
  log?: (message: string, detail: Record<string, unknown>) => void;
}

export type DeleteVideoResult = { ok: true } | { ok: false; status: 403 | 404 | 409; error: string };

export async function deleteVideo(
  ctx: WorkspaceContext,
  videoId: string,
  deps: DeleteVideoDeps = defaultDeleteDeps(ctx),
): Promise<DeleteVideoResult> {
  if (!hasRole(ctx, "EDITOR")) return { ok: false, status: 403, error: "You don't have permission to delete videos." };
  const video = await deps.store.find(videoId);
  if (!video || video.status === "DELETED") return { ok: false, status: 404, error: "Video not found" };
  // The worker reads the file while it posts; deleting it now would break those posts.
  if ((await deps.store.activeTargets(video.id)) > 0) {
    return { ok: false, status: 409, error: "This video is still being posted. Delete it once posting finishes." };
  }

  // The row first, so the library and the composer stop offering it even if storage is slow.
  await deps.store.markDeleted(video.id);
  const log = deps.log ?? ((m, d) => console.warn(m, d));
  const jobs: Promise<unknown>[] = [];
  if (video.uploadId) jobs.push(deps.storage.abortMultipart(video.r2Key, video.uploadId));
  if (video.r2Key && video.r2Key !== "pending") jobs.push(deps.storage.delete(video.r2Key));
  if (video.thumbnailKey) jobs.push(deps.storage.delete(video.thumbnailKey));
  const results = await Promise.allSettled(jobs);
  const failed = results.filter((r) => r.status === "rejected").length;
  // Keys hold only workspace and video ids, so they're safe to log for a manual clean-up.
  if (failed) log("video file delete failed", { videoId: video.id, failed, keys: [video.r2Key, video.thumbnailKey] });
  return { ok: true };
}

export function prismaDeleteVideoStore(workspaceId: string): DeleteVideoStore {
  const db = workspaceDb(workspaceId);
  return {
    find: (id) =>
      db.video.findUnique({
        where: { id },
        select: { id: true, status: true, r2Key: true, thumbnailKey: true, uploadId: true },
      }),
    activeTargets: (id) => db.postTarget.count({ where: { post: { videoId: id }, status: { in: ["QUEUED", "POSTING"] } } }),
    markDeleted: async (id) => {
      await db.video.update({ where: { id }, data: { status: "DELETED", uploadId: null, thumbnailKey: null } });
    },
  };
}

const defaultDeleteDeps = (ctx: WorkspaceContext): DeleteVideoDeps => ({
  store: prismaDeleteVideoStore(ctx.workspaceId),
  storage: getStorage(),
});
