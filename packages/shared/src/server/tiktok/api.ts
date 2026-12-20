/**
 * TikTok API client contract (Login Kit + Content Posting API, FILE_UPLOAD only), shared by the web
 * app (OAuth, creator_info, revoke) and the worker (publishing). Two drivers: real.ts and mock.ts,
 * picked by PLATFORM_DRIVER in index.ts.
 *
 * Tokens pass through these methods but are never logged, and errors carry only TikTok's error code
 * and a user-safe message (CLAUDE.md rule 2).
 */
import type { CreatorInfo } from "../../adapter";
import type { ChunkPlan } from "./chunks";

/**
 * Sent to TikTok as "user.info.basic,video.publish", exactly. video.list (public video counts for Stats)
 * is not requested yet, so TikTok Stats stay empty; add it back here when the app asks for it in review.
 */
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish"] as const;

export interface TikTokTokens {
  accessToken: string;
  /** TikTok rotates this on every refresh: always store the new one. */
  refreshToken: string;
  /** Access tokens last about 2 hours. */
  expiresAt: Date;
  /** Refresh tokens last about 180 days. */
  refreshExpiresAt: Date;
  openId: string;
  scope: string;
}

export interface TikTokUser {
  openId: string;
  displayName: string;
  avatarUrl?: string;
}

export interface TikTokCreatorInfo extends CreatorInfo {
  avatarUrl?: string;
  username?: string;
}

/** `post_info` of video/init. Built from tiktokOptionsSchema output, never from raw input. */
export interface TikTokPostInfo {
  title: string;
  privacyLevel: string;
  disableComment: boolean;
  disableDuet: boolean;
  disableStitch: boolean;
  /** "Branded content" (paid partnership). */
  brandContentToggle: boolean;
  /** "Your brand" (promotional content). */
  brandOrganicToggle: boolean;
}

export const TIKTOK_STATUSES = [
  "PROCESSING_UPLOAD",
  "PROCESSING_DOWNLOAD",
  "SEND_TO_USER_INBOX",
  "PUBLISH_COMPLETE",
  "FAILED",
] as const;
export type TikTokStatus = (typeof TIKTOK_STATUSES)[number];

export interface TikTokPublishStatus {
  status: TikTokStatus;
  failReason?: string;
  /** Present once the post is public. Private (SELF_ONLY) posts have none. */
  publicPostIds: string[];
}

export interface TikTokChunk {
  /** First byte, inclusive. */
  start: number;
  /** Last byte, inclusive (Content-Range style). */
  end: number;
  total: number;
  body: Uint8Array;
  contentType: string;
}

export interface TikTokApi {
  readonly driver: "real" | "mock";
  /** Where to send the browser. The mock returns a same-site path. */
  authorizeUrl(p: { state: string; codeChallenge?: string }): string;
  exchangeCode(p: { code: string; codeVerifier?: string }): Promise<TikTokTokens>;
  refresh(refreshToken: string): Promise<TikTokTokens>;
  revoke(accessToken: string): Promise<void>;
  userInfo(accessToken: string): Promise<TikTokUser>;
  /** Call before every composer render and every publish (TikTok's UX rules). */
  creatorInfo(accessToken: string): Promise<TikTokCreatorInfo>;
  initFileUpload(
    accessToken: string,
    postInfo: TikTokPostInfo,
    plan: ChunkPlan,
  ): Promise<{ publishId: string; uploadUrl: string }>;
  /** "partial" for 206, "complete" for 201 (the last chunk). */
  putChunk(uploadUrl: string, chunk: TikTokChunk): Promise<"partial" | "complete">;
  fetchStatus(accessToken: string, publishId: string): Promise<TikTokPublishStatus>;
  /** Counts for the creator's PUBLIC videos, keyed by post id. Ids TikTok doesn't return are absent. */
  queryVideos(accessToken: string, videoIds: string[]): Promise<Map<string, TikTokVideoStats>>;
}

export interface TikTokVideoStats {
  views: number;
  likes: number;
  comments: number;
  shares: number;
}
