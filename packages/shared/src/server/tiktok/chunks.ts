/**
 * FILE_UPLOAD chunk plan, per TikTok's media transfer rules:
 *  - each chunk 5 to 64 MB, uploaded in order; a video under 5 MB goes up whole as one chunk;
 *  - total_chunk_count = floor(video_size / chunk_size), and the remainder joins the LAST chunk,
 *    which may be up to 128 MB;
 *  - at most 1000 chunks.
 * We use 10 MB chunks so the worker holds at most ~20 MB at a time (CLAUDE.md rule 6).
 */
export const TIKTOK_MIN_CHUNK = 5 * 1024 * 1024;
export const TIKTOK_MAX_CHUNK = 64 * 1024 * 1024;
export const TIKTOK_MAX_LAST_CHUNK = 128 * 1024 * 1024;
export const TIKTOK_CHUNK_SIZE = 10 * 1024 * 1024;

export interface ChunkPlan {
  videoSize: number;
  chunkSize: number;
  totalChunkCount: number;
  /** Inclusive byte ranges, in upload order. */
  chunks: { start: number; end: number }[];
}

export function planChunks(videoSize: number, preferred = TIKTOK_CHUNK_SIZE): ChunkPlan {
  if (!Number.isInteger(videoSize) || videoSize <= 0) throw new Error("Video size must be a positive integer");
  if (preferred < TIKTOK_MIN_CHUNK || preferred > TIKTOK_MAX_CHUNK) {
    throw new Error("Chunk size must be between 5 MB and 64 MB");
  }
  // Under 5 MB, or no bigger than one chunk: a single whole upload.
  const chunkSize = videoSize <= preferred ? videoSize : preferred;
  const totalChunkCount = Math.floor(videoSize / chunkSize);
  if (totalChunkCount > 1000) throw new Error("Video needs more than 1000 chunks");
  const chunks = Array.from({ length: totalChunkCount }, (_, i) => {
    const start = i * chunkSize;
    const last = i === totalChunkCount - 1;
    return { start, end: (last ? videoSize : start + chunkSize) - 1 };
  });
  const lastSize = chunks.at(-1)!.end - chunks.at(-1)!.start + 1;
  if (lastSize > TIKTOK_MAX_LAST_CHUNK) throw new Error("Last chunk would exceed 128 MB");
  return { videoSize, chunkSize, totalChunkCount, chunks };
}
