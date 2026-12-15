/**
 * Object storage behind one interface (docs/NO_COST_MODE.md), so R2 and the local-disk stand-in
 * are interchangeable by setting STORAGE_DRIVER. Server-only.
 *
 * The browser uploads straight to storage with signed part URLs (CLAUDE.md rule 6). Only the
 * dev-only local driver routes bytes through the web app, and its route is off in production.
 */
import type { VIDEO_LIMITS } from "../limits";

/** Signed part URLs. Generous, because one part on a slow mobile connection can take minutes. */
export const SIGNED_PART_TTL_SEC = 15 * 60;
/** Signed read URLs for the worker (and, later, platforms that pull from a URL). */
export const SIGNED_GET_TTL_SEC = 15 * 60;

export interface CompletedPart {
  partNumber: number;
  /** The ETag storage returned for the part, quoted or not. */
  etag: string;
}

export interface StoredPart {
  partNumber: number;
  sizeBytes: number;
}

export interface StoredObjectInfo {
  sizeBytes: number;
  contentType?: string;
}

export interface ObjectStorage {
  readonly driver: "r2" | "local";
  createMultipart(key: string, mimeType: string): Promise<{ uploadId: string }>;
  /** A URL the browser PUTs one part to. The response carries the part's ETag. */
  signPart(key: string, uploadId: string, partNumber: number): Promise<string>;
  /**
   * The parts stored so far for an open upload, in part order, with their ETags so the server can
   * complete without trusting the client. Throws StorageError NOT_FOUND if the upload is gone
   * (completed, aborted, or expired by the bucket).
   */
  listParts(key: string, uploadId: string): Promise<(StoredPart & CompletedPart)[]>;
  completeMultipart(key: string, uploadId: string, parts: CompletedPart[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  /** Short-lived read URL. */
  signGet(key: string, ttlSec?: number): Promise<string>;
  getStream(key: string): Promise<ReadableStream<Uint8Array>>;
  /** What actually landed, so the server can re-validate after an upload. Null if missing. */
  head(key: string): Promise<StoredObjectInfo | null>;
  delete(key: string): Promise<void>;
  /** Small server-side writes only (thumbnails). Video bytes never go through here (rule 6). */
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
}

/** Errors the storage drivers throw, so routes can map them to HTTP statuses. */
export class StorageError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "INVALID" | "FORBIDDEN" | "TOO_LARGE",
    message: string,
  ) {
    super(message);
    this.name = "StorageError";
  }
}

type VideoMime = (typeof VIDEO_LIMITS.mimeTypes)[number];

/** Object key for a video's thumbnail, next to the video under the workspace prefix. */
export function thumbnailKey(workspaceId: string, videoId: string): string {
  return `ws/${workspaceId}/thumbs/${videoId}.jpg`;
}

/** Object key for a video. Prefixed by workspace so a key can't collide across tenants. */
export function videoKey(workspaceId: string, videoId: string, mimeType: VideoMime): string {
  const ext = mimeType === "video/quicktime" ? "mov" : "mp4";
  return `ws/${workspaceId}/videos/${videoId}.${ext}`;
}
