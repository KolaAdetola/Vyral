/**
 * FILE_UPLOAD chunk plan, per TikTok's media transfer rules:
 *  - each chunk 5 to 64 MB, uploaded in order; a video under 5 MB goes up whole as one chunk,
 *    with chunk_size = video_size;
 *  - total_chunk_count = floor(video_size / chunk_size), and the remainder joins the LAST chunk,
 *    which may be up to 128 MB;
 *  - at most 1000 chunks.
 *
 * The trap: with a fixed chunk size C, a video between C and 2C gets floor(...) = 1, so it would be
 * declared as ONE chunk of size C while that one chunk carries the whole video. TikTok rejects that
 * ("The chunk size is invalid", invalid_params). Such videos are split into two near-equal chunks.
 *
 * We use 10 MB chunks so the worker holds at most ~20 MB at a time and never a whole video above
 * 10 MB (CLAUDE.md rule 6).
 */
export const TIKTOK_MIN_CHUNK = 5 * 1024 * 1024;
export const TIKTOK_MAX_CHUNK = 64 * 1024 * 1024;
export const TIKTOK_MAX_LAST_CHUNK = 128 * 1024 * 1024;
export const TIKTOK_MAX_CHUNK_COUNT = 1000;
export const TIKTOK_CHUNK_SIZE = 10 * 1024 * 1024;

export interface ChunkPlan {
  videoSize: number;
  chunkSize: number;
  totalChunkCount: number;
  /** Inclusive byte ranges, in upload order. */
  chunks: { start: number; end: number }[];
}

/** Bytes in the last chunk: video_size - chunk_size * (total_chunk_count - 1). */
export function lastChunkSize(plan: Pick<ChunkPlan, "videoSize" | "chunkSize" | "totalChunkCount">): number {
  return plan.videoSize - plan.chunkSize * (plan.totalChunkCount - 1);
}

/** The chunk_size to declare to TikTok for a video of this size. */
function chooseChunkSize(videoSize: number, preferred: number): number {
  // At or below one chunk: send it whole (this also covers every video under 5 MB).
  if (videoSize <= preferred) return videoSize;
  // Between one and two chunks: floor would say 1 chunk. Split in two instead, so neither half
  // breaks the 5 MB minimum and the worker never holds the whole video.
  if (videoSize < 2 * preferred) {
    const half = Math.floor(videoSize / 2);
    return half >= TIKTOK_MIN_CHUNK ? half : videoSize;
  }
  return preferred;
}

export function planChunks(videoSize: number, preferred = TIKTOK_CHUNK_SIZE): ChunkPlan {
  if (!Number.isInteger(videoSize) || videoSize <= 0) throw new Error("Video size must be a positive integer");
  if (!Number.isInteger(preferred) || preferred < TIKTOK_MIN_CHUNK || preferred > TIKTOK_MAX_CHUNK) {
    throw new Error("Chunk size must be between 5 MB and 64 MB");
  }
  const chunkSize = chooseChunkSize(videoSize, preferred);
  const totalChunkCount = Math.floor(videoSize / chunkSize);
  const chunks = Array.from({ length: totalChunkCount }, (_, i) => {
    const start = i * chunkSize;
    const last = i === totalChunkCount - 1;
    return { start, end: (last ? videoSize : start + chunkSize) - 1 };
  });
  const plan = { videoSize, chunkSize, totalChunkCount, chunks };
  const problem = chunkPlanProblem(plan);
  if (problem) throw new Error(`Invalid TikTok chunk plan: ${problem}`);
  return plan;
}

/**
 * Checks a plan against TikTok's rules and that it covers every byte exactly once.
 * Returns what is wrong, or null when the plan is valid.
 */
export function chunkPlanProblem(plan: ChunkPlan): string | null {
  const { videoSize, chunkSize, totalChunkCount, chunks } = plan;
  if (totalChunkCount < 1 || chunks.length !== totalChunkCount) return "chunk count doesn't match the chunks";
  if (totalChunkCount > TIKTOK_MAX_CHUNK_COUNT) return "more than 1000 chunks";
  if (totalChunkCount !== Math.floor(videoSize / chunkSize)) return "total_chunk_count isn't floor(video_size / chunk_size)";
  if (totalChunkCount === 1) {
    if (chunkSize !== videoSize) return "a single chunk must be the whole video";
    if (videoSize > TIKTOK_MAX_CHUNK) return "a single chunk is over 64 MB";
  } else if (chunkSize < TIKTOK_MIN_CHUNK || chunkSize > TIKTOK_MAX_CHUNK) {
    return "chunk_size is outside 5 to 64 MB";
  }
  let next = 0;
  for (const [i, c] of chunks.entries()) {
    if (c.start !== next || c.end < c.start) return "chunks don't cover the video in order";
    const len = c.end - c.start + 1;
    const isLast = i === chunks.length - 1;
    if (!isLast && len !== chunkSize) return "a chunk other than the last isn't chunk_size long";
    if (isLast && len !== lastChunkSize(plan)) return "the last chunk doesn't hold the remainder";
    if (isLast && len > TIKTOK_MAX_LAST_CHUNK) return "the last chunk is over 128 MB";
    next = c.end + 1;
  }
  if (next !== videoSize) return "chunks don't cover the whole video";
  return null;
}
