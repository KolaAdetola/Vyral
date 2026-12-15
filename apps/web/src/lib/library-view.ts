/**
 * The library's pure parts, safe for the browser: card data from a row, and search matching.
 * The database side is in library.ts.
 */
import type { VideoStatus } from "@vywal/db";

export type LibraryStatus = "uploading" | "ready" | "posted" | "failed";

export interface LibraryRow {
  id: string;
  status: VideoStatus;
  fileName: string | null;
  durationSec: number | null;
  sizeBytes: bigint | null;
  createdAt: Date;
  thumbnailKey: string | null;
  /** The newest post's shared title, if any. */
  latestTitle: string | null;
  /** At least one account has this video live. */
  posted: boolean;
}

export interface LibraryItem {
  id: string;
  title: string;
  status: LibraryStatus;
  durationSec: number | null;
  sizeBytes: number | null;
  createdAt: Date;
  hasThumbnail: boolean;
  /** Only ready videos can be picked for a new post. */
  canPost: boolean;
}

/** "jollof-round-2.mp4" → "jollof-round-2". */
export const stripExtension = (name: string) => name.replace(/\.(mp4|mov|m4v)$/i, "");

/** Pure: one card. Title: the latest post's title, else the file name, else the date. */
export function libraryItem(row: LibraryRow): LibraryItem {
  const title =
    row.latestTitle?.trim() ||
    (row.fileName ? stripExtension(row.fileName) : "") ||
    `Video from ${row.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
  const status: LibraryStatus =
    row.status === "UPLOADING" ? "uploading" : row.status === "FAILED" ? "failed" : row.posted ? "posted" : "ready";
  return {
    id: row.id,
    title,
    status,
    durationSec: row.durationSec,
    sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
    createdAt: row.createdAt,
    hasThumbnail: Boolean(row.thumbnailKey),
    canPost: row.status === "READY",
  };
}

/** Case-insensitive match on the title, for the search box. */
export function matchesSearch(item: Pick<LibraryItem, "title">, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || item.title.toLowerCase().includes(q);
}

/** The grid both the page skeleton and the client grid use. */
export const LIBRARY_GRID = "grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4";
