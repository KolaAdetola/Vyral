/**
 * TikTok adapter (Content Posting API, Direct Post, FILE_UPLOAD only):
 *   creator_info (check privacy level and duration) -> video/init -> PUT the file in chunks,
 *   streamed from storage -> poll status until PUBLISH_COMPLETE.
 *
 * The publish_id is reported (onProgress) only once TikTok has the WHOLE file, so a retry after a
 * crash resumes polling it and never posts twice; an incomplete upload is simply started again
 * (TikTok never publishes a partial upload). Every error is a PlatformError (CLAUDE.md rule 4).
 * Never logs tokens or bodies.
 */
import {
  PlatformError,
  TEXT_LIMITS,
  VIDEO_LIMITS,
  tiktokOptionsSchema,
  type AccountCredentials,
  type CreatorInfo,
  type Metrics,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
  type PublishTarget,
  type PublishVideo,
  type TokenRefreshResult,
  type ValidationIssue,
} from "@vywal/shared";
import {
  lastChunkSize,
  mapTikTokError,
  planChunks,
  type ChunkPlan,
  type TikTokApi,
  type TikTokPostInfo,
} from "@vywal/shared/server";

export const TIKTOK_POLL_INTERVAL_MS = 5_000; // status/fetch allows 30 per minute
export const TIKTOK_POLL_TIMEOUT_MS = 10 * 60_000;

/** Rules shared by the real adapter and the mock: caption length, file type, the sharing rules. */
export function validateTikTok(target: PublishTarget, video: PublishVideo): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const limit = TEXT_LIMITS.TIKTOK.caption;
  if (target.caption.length > limit) {
    issues.push({ severity: "error", field: "caption", message: `Caption is over ${limit} characters.` });
  }
  if (!(VIDEO_LIMITS.mimeTypes as readonly string[]).includes(video.mimeType)) {
    issues.push({ severity: "error", field: "video", message: "Use an MP4 or MOV file." });
  }
  if (video.sizeBytes > VIDEO_LIMITS.maxSizeBytes || video.durationSec > VIDEO_LIMITS.maxDurationSec) {
    issues.push({ severity: "error", field: "video", message: "The video is too long or too large." });
  }
  const parsed = tiktokOptionsSchema.safeParse(target.platformOptions ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ severity: "error", field: "platformOptions", message: issue.message });
    }
  }
  return issues;
}

/** Turns validated options + creator settings into TikTok's post_info. */
export function toPostInfo(target: PublishTarget, creator: CreatorInfo): TikTokPostInfo {
  const parsed = tiktokOptionsSchema.safeParse(target.platformOptions ?? {});
  if (!parsed.success) {
    throw new PlatformError("INVALID_MEDIA", parsed.error.issues[0]?.message ?? "The TikTok settings aren't valid.");
  }
  const o = parsed.data;
  if (!creator.privacyLevelOptions.includes(o.privacyLevel)) throw mapTikTokError("privacy_level_option_mismatch");
  return {
    title: target.caption,
    privacyLevel: o.privacyLevel,
    // Off unless the user ticked it AND the creator allows it.
    disableComment: !o.allowComment || creator.commentDisabled,
    disableDuet: !o.allowDuet || creator.duetDisabled,
    disableStitch: !o.allowStitch || creator.stitchDisabled,
    brandContentToggle: o.commercialContent && o.brandedContent,
    brandOrganicToggle: o.commercialContent && o.yourBrand,
  };
}

/** Reads a byte stream and yields exactly the planned chunks, holding at most one chunk in memory. */
export async function* readPlannedChunks(body: ReadableStream<Uint8Array>, plan: ChunkPlan) {
  const reader = body.getReader();
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  try {
    for (const range of plan.chunks) {
      const need = range.end - range.start + 1;
      while (pendingBytes < need) {
        const { done, value } = await reader.read();
        if (done) throw new PlatformError("UNKNOWN", "The stored video is shorter than expected.");
        pending.push(value);
        pendingBytes += value.byteLength;
      }
      const joined = Buffer.concat(pending, pendingBytes);
      yield { ...range, body: joined.subarray(0, need) };
      const rest = joined.subarray(need);
      pending = rest.byteLength ? [rest] : [];
      pendingBytes = rest.byteLength;
    }
    if (pendingBytes > 0 || !(await reader.read()).done) {
      throw new PlatformError("UNKNOWN", "The stored video is longer than expected.");
    }
  } finally {
    reader.releaseLock();
  }
}

/** Numbers only: never URLs, tokens or platform bodies. */
export type TikTokPlanLog = (msg: string, fields: Record<string, number>) => void;

export interface TikTokAdapterOptions {
  api: TikTokApi;
  log?: TikTokPlanLog;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}

export class TikTokAdapter implements PlatformAdapter {
  readonly platform = "TIKTOK" as const;
  private readonly api: TikTokApi;
  private readonly log: TikTokPlanLog;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly pollIntervalMs: number;
  private readonly pollTimeoutMs: number;

  constructor(opts: TikTokAdapterOptions) {
    this.api = opts.api;
    this.log = opts.log ?? (() => {});
    this.fetchImpl = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.pollIntervalMs = opts.pollIntervalMs ?? TIKTOK_POLL_INTERVAL_MS;
    this.pollTimeoutMs = opts.pollTimeoutMs ?? TIKTOK_POLL_TIMEOUT_MS;
  }

  async publish({ target, video, account, onProgress, resumeExternalId }: PublishInput): Promise<PublishResult> {
    const token = account.accessToken;
    if (resumeExternalId) {
      await onProgress?.("PROCESSING", { externalPostId: resumeExternalId });
      return this.waitForPublish(token, resumeExternalId);
    }

    // TikTok's rules: check the creator's current settings right before posting.
    const creator = await this.api.creatorInfo(token);
    if (!creator.canPostNow) throw mapTikTokError("spam_risk_too_many_posts");
    if (creator.maxVideoDurationSec > 0 && video.durationSec > creator.maxVideoDurationSec) {
      throw mapTikTokError("duration_check_failed");
    }
    const postInfo = toPostInfo(target, creator);

    const plan = planChunks(video.sizeBytes);
    this.log("tiktok: upload plan", {
      video_size: plan.videoSize,
      chunk_size: plan.chunkSize,
      total_chunk_count: plan.totalChunkCount,
      last_chunk_size: lastChunkSize(plan),
    });
    await onProgress?.("UPLOADING");
    const { publishId, uploadUrl } = await this.api.initFileUpload(token, postInfo, plan);

    let res: Response;
    try {
      res = await this.fetchImpl(video.signedUrl);
    } catch (cause) {
      throw new PlatformError("PLATFORM_DOWN", "Couldn't read the video from storage. Vywal will try again.", { cause });
    }
    if (!res.ok || !res.body) {
      throw new PlatformError("PLATFORM_DOWN", "Couldn't read the video from storage. Vywal will try again.", {
        platformCode: `storage_http_${res.status}`,
      });
    }

    let last: "partial" | "complete" = "partial";
    for await (const chunk of readPlannedChunks(res.body, plan)) {
      last = await this.api.putChunk(uploadUrl, { ...chunk, total: plan.videoSize, contentType: video.mimeType });
    }
    if (last !== "complete") throw new PlatformError("UNKNOWN", "TikTok didn't confirm the end of the upload.");

    // TikTok has the whole file: from here a retry must resume, never re-upload.
    await onProgress?.("PROCESSING", { externalPostId: publishId });
    return this.waitForPublish(token, publishId, creator.username ?? undefined);
  }

  private async waitForPublish(token: string, publishId: string, username?: string): Promise<PublishResult> {
    const deadline = this.now() + this.pollTimeoutMs;
    for (;;) {
      const s = await this.api.fetchStatus(token, publishId);
      if (s.status === "PUBLISH_COMPLETE") {
        const postId = s.publicPostIds[0];
        // Private (SELF_ONLY) posts have no public id; keep the publish_id so the post is traceable.
        return postId
          ? { externalPostId: postId, externalPostUrl: username ? `https://www.tiktok.com/@${username}/video/${postId}` : undefined }
          : { externalPostId: publishId };
      }
      if (s.status === "FAILED") throw mapTikTokError(s.failReason);
      if (this.now() + this.pollIntervalMs > deadline) {
        throw new PlatformError("PLATFORM_DOWN", "TikTok is still processing the video. Vywal will check again.", {
          platformCode: "processing_timeout",
        });
      }
      await this.sleep(this.pollIntervalMs);
    }
  }

  async refreshToken(account: AccountCredentials): Promise<TokenRefreshResult> {
    if (!account.refreshToken) {
      throw new PlatformError("AUTH_EXPIRED", "Your TikTok connection has expired. Reconnect TikTok and try again.");
    }
    const t = await this.api.refresh(account.refreshToken);
    // TikTok rotates the refresh token: return the new one so the job stores it.
    return { accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt.toISOString() };
  }

  getCreatorInfo(account: AccountCredentials) {
    return this.api.creatorInfo(account.accessToken);
  }

  /**
   * TikTok only reports counts for PUBLIC videos. A private (SELF_ONLY) post is stored under its
   * publish_id ("v_pub..."), which TikTok can't query, so it has no stats: null.
   */
  async fetchMetrics(account: AccountCredentials, externalPostId: string): Promise<Metrics | null> {
    if (isPublishId(externalPostId)) return null;
    const stats = await this.api.queryVideos(account.accessToken, [externalPostId]);
    return stats.get(externalPostId) ?? null;
  }

  validate(target: PublishTarget, video: PublishVideo): ValidationIssue[] {
    return validateTikTok(target, video);
  }
}

/** TikTok publish ids start with "v_pub"; public post ids are numeric. */
export const isPublishId = (id: string) => id.startsWith("v_pub");
