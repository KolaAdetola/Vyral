/**
 * YouTube adapter (YouTube Data API v3), built on plain fetch to keep the worker small.
 *
 * Rules (CLAUDE.md): throws only PlatformError; never logs tokens or request/response bodies;
 * holds no state. Streams the video from R2 to YouTube and never buffers it in memory.
 * Until the YouTube API audit passes, every upload is forced to private; with
 * YOUTUBE_AUDIT_PASSED=true it uses the visibility chosen in the composer.
 */
import {
  PlatformError,
  TEXT_LIMITS,
  VIDEO_LIMITS,
  toPlatformError,
  youtubeOptionsSchema,
  type AccountCredentials,
  type Metrics,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
  type PublishTarget,
  type PublishVideo,
  type TokenRefreshResult,
  type ValidationIssue,
} from "@vywal/shared";
import { YOUTUBE_MESSAGES as MESSAGES, mapYouTubeError, readGoogleErrorBody as readErrorBody } from "@vywal/shared/server";

export { mapYouTubeError };

const UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface YouTubeAdapterConfig {
  clientId: string;
  clientSecret: string;
  /** True once the YouTube API audit has passed; until then every upload is private. */
  auditPassed?: boolean;
  /** Injected so tests never hit the network. */
  fetch?: typeof fetch;
}

export class YouTubeAdapter implements PlatformAdapter {
  readonly platform = "YOUTUBE" as const;
  private readonly fetch: typeof fetch;

  constructor(private readonly config: YouTubeAdapterConfig) {
    this.fetch = config.fetch ?? fetch;
  }

  async publish({ target, video, account }: PublishInput): Promise<PublishResult> {
    // Validated on the way in; checked again here. Without the creator's own "made for kids"
    // answer we don't upload: guessing it would be a legal declaration made on their behalf.
    const parsed = youtubeOptionsSchema.safeParse(target.platformOptions ?? {});
    if (!parsed.success) {
      throw new PlatformError(
        "INVALID_MEDIA",
        "This post is missing YouTube's \"made for kids\" answer. Create the post again and answer it.",
      );
    }
    const options = parsed.data;
    try {
      // 1. Open a resumable upload session with the video's metadata.
      const init = await this.fetch(UPLOAD_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${account.accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(video.sizeBytes),
          "X-Upload-Content-Type": video.mimeType,
        },
        body: JSON.stringify({
          snippet: {
            title: target.title ?? target.caption.slice(0, TEXT_LIMITS.YOUTUBE.title),
            description: target.caption,
            // Optional: sent only when the user set them, so YouTube's defaults apply otherwise.
            ...(options.tags?.length ? { tags: options.tags } : {}),
            ...(options.categoryId ? { categoryId: options.categoryId } : {}),
          },
          status: {
            // Forced private until the YouTube API audit passes (docs/YOUTUBE.md).
            privacyStatus: this.config.auditPassed ? options.privacyStatus : "private",
            selfDeclaredMadeForKids: options.madeForKids,
          },
        }),
      });
      if (!init.ok) {
        throw mapYouTubeError(init.status, await readErrorBody(init), init.headers.get("retry-after"));
      }
      const sessionUrl = init.headers.get("location");
      if (!sessionUrl) throw new PlatformError("PLATFORM_DOWN", MESSAGES.PLATFORM_DOWN);

      // 2. Stream the file from R2 straight into the upload session (no buffering).
      const source = await this.fetch(video.signedUrl);
      if (!source.ok || !source.body) {
        throw source.status === 404 || source.status === 403
          ? new PlatformError("INVALID_MEDIA", "The video file is missing from storage. Upload it again.")
          : new PlatformError("PLATFORM_DOWN", "Couldn't read the video from storage. We'll retry.");
      }
      const upload = await this.fetch(sessionUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${account.accessToken}`,
          "Content-Type": video.mimeType,
          "Content-Length": String(video.sizeBytes),
        },
        body: source.body,
        // Required by Node's fetch to send a streaming request body.
        duplex: "half",
      } as RequestInit & { duplex: "half" });
      if (!upload.ok) {
        throw mapYouTubeError(upload.status, await readErrorBody(upload), upload.headers.get("retry-after"));
      }
      const { id } = (await upload.json()) as { id?: string };
      if (!id) throw new PlatformError("UNKNOWN", MESSAGES.UNKNOWN);
      return { externalPostId: id, externalPostUrl: `https://www.youtube.com/watch?v=${id}` };
    } catch (e) {
      // Network failures (DNS, reset) are transient.
      if (e instanceof TypeError) {
        throw new PlatformError("PLATFORM_DOWN", MESSAGES.PLATFORM_DOWN, { cause: e });
      }
      throw toPlatformError(e);
    }
  }

  async refreshToken(account: AccountCredentials): Promise<TokenRefreshResult> {
    if (!account.refreshToken) throw new PlatformError("AUTH_EXPIRED", MESSAGES.AUTH_EXPIRED);
    try {
      const res = await this.fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          refresh_token: account.refreshToken,
          grant_type: "refresh_token",
        }),
      });
      if (!res.ok) throw mapYouTubeError(res.status, await readErrorBody(res));
      const body = (await res.json()) as { access_token: string; expires_in: number; refresh_token?: string };
      return {
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        expiresAt: new Date(Date.now() + body.expires_in * 1000).toISOString(),
      };
    } catch (e) {
      if (e instanceof TypeError) {
        throw new PlatformError("PLATFORM_DOWN", MESSAGES.PLATFORM_DOWN, { cause: e });
      }
      throw toPlatformError(e);
    }
  }

  /** Null when YouTube no longer has the video (deleted on YouTube). */
  async fetchMetrics(account: AccountCredentials, externalPostId: string): Promise<Metrics | null> {
    try {
      const url = `${VIDEOS_URL}?part=statistics&id=${encodeURIComponent(externalPostId)}`;
      const res = await this.fetch(url, { headers: { Authorization: `Bearer ${account.accessToken}` } });
      if (!res.ok) throw mapYouTubeError(res.status, await readErrorBody(res));
      const body = (await res.json()) as {
        items?: { statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[];
      };
      if (!body.items?.length) return null;
      const s = body.items[0]!.statistics ?? {};
      // YouTube has no share count in the Data API.
      return {
        views: Number(s.viewCount ?? 0),
        likes: Number(s.likeCount ?? 0),
        comments: Number(s.commentCount ?? 0),
        shares: 0,
      };
    } catch (e) {
      if (e instanceof TypeError) {
        throw new PlatformError("PLATFORM_DOWN", MESSAGES.PLATFORM_DOWN, { cause: e });
      }
      throw toPlatformError(e);
    }
  }

  validate(target: PublishTarget, video: PublishVideo): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const limits = TEXT_LIMITS.YOUTUBE;
    if (!target.title?.trim()) {
      issues.push({ severity: "error", field: "title", message: "YouTube needs a title." });
    } else if (limits.title && target.title.length > limits.title) {
      issues.push({ severity: "error", field: "title", message: `Title is over ${limits.title} characters.` });
    }
    if (target.caption.length > limits.caption) {
      issues.push({ severity: "error", field: "caption", message: `Description is over ${limits.caption} characters.` });
    }
    if (/[<>]/.test(`${target.title ?? ""}${target.caption}`)) {
      issues.push({ severity: "error", field: "caption", message: "YouTube doesn't allow < or > in titles or descriptions." });
    }
    if (!(VIDEO_LIMITS.mimeTypes as readonly string[]).includes(video.mimeType)) {
      issues.push({ severity: "error", field: "video", message: "Use an MP4 or MOV file." });
    }
    if (video.sizeBytes > VIDEO_LIMITS.maxSizeBytes || video.durationSec > VIDEO_LIMITS.maxDurationSec) {
      issues.push({ severity: "error", field: "video", message: "The video is too long or too large." });
    }
    return issues;
  }
}
