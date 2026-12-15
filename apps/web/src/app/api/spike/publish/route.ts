/**
 * POST /api/spike/publish: confirm the upload landed in R2, then create one Post with one
 * PostTarget and enqueue exactly one publish job for it (keyed by the target's idempotencyKey).
 */
import { workspaceDb } from "@vywal/db";
import {
  PUBLISH_JOB_OPTIONS,
  QUEUES,
  VIDEO_LIMITS,
  spikePublishSchema,
  type PublishJobData,
} from "@vywal/shared";
import { getStorage } from "@vywal/shared/server";
import { readJson } from "@/lib/http";
import { badRequest, getQueue, notFound, spikeActingUserId, spikeEnabled } from "@/lib/spike";

export async function POST(request: Request) {
  if (!spikeEnabled()) return notFound();

  const body = await readJson(request);
  if (body.tooLarge) return new Response(null, { status: 413 });
  const parsed = spikePublishSchema.safeParse(body.value);
  if (!parsed.success) return badRequest(parsed.error);
  const { workspaceId, videoId, socialAccountId, uploadId, etag, title, caption, madeForKids } = parsed.data;

  const userId = await spikeActingUserId(workspaceId);
  if (!userId) return notFound();

  // Both lookups are workspace-scoped, so a video or account from another workspace is "not found".
  const db = workspaceDb(workspaceId);
  const [video, account] = await Promise.all([
    db.video.findFirst({ where: { id: videoId } }),
    db.socialAccount.findFirst({ where: { id: socialAccountId, platform: "YOUTUBE" } }),
  ]);
  if (!video) return notFound();
  if (!account) return badRequest("Connect a YouTube account to this workspace first");
  if (account.status !== "ACTIVE") return badRequest("Reconnect the YouTube account first");

  if (video.status === "UPLOADING") {
    const storage = getStorage();
    let completeFailed = false;
    try {
      await storage.completeMultipart(video.r2Key, uploadId, [{ partNumber: 1, etag }]);
    } catch {
      // An earlier request may already have completed it; head() below tells us which.
      completeFailed = true;
    }
    // Re-validate what actually landed in storage; never trust the client's report.
    const stored = await storage.head(video.r2Key);
    const sizeOk =
      stored && stored.sizeBytes > 0 && stored.sizeBytes <= VIDEO_LIMITS.maxSizeBytes &&
      BigInt(stored.sizeBytes) === video.sizeBytes;
    if (!stored) {
      return badRequest(
        completeFailed ? "The upload couldn't be completed. Upload it again." : "The upload hasn't finished yet",
      );
    }
    if (!sizeOk || stored.contentType !== video.mimeType) {
      await db.video.update({ where: { id: video.id }, data: { status: "FAILED" } });
      return badRequest("The uploaded file doesn't match what was expected. Upload it again.");
    }
    await db.video.update({ where: { id: video.id }, data: { status: "READY" } });
  } else if (video.status !== "READY") {
    return badRequest("This video can't be published");
  }

  const post = await db.post.create({
    data: { workspaceId, videoId: video.id, createdBy: userId, sharedTitle: title, sharedCaption: caption ?? "" },
  });
  const target = await db.postTarget.create({
    data: {
      workspaceId,
      postId: post.id,
      socialAccountId: account.id,
      // Forced private until the YouTube audit passes; madeForKids is the user's own answer.
      platformOptions: { privacyStatus: "private", madeForKids },
    },
  });

  await getQueue().enqueue<PublishJobData>(
    QUEUES.publish,
    { postTargetId: target.id, workspaceId },
    { ...PUBLISH_JOB_OPTIONS, singletonKey: target.idempotencyKey },
  );

  return Response.json({ postId: post.id, postTargetId: target.id, status: target.status });
}
