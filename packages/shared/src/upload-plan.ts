import { UPLOAD } from "./limits";

/**
 * How a file of `sizeBytes` splits into multipart parts. Shared so the browser slices the file
 * exactly the way the server later checks it. Every part is `partSize` except the last, which
 * holds the remainder (R2 needs parts of 5 MiB or more, except the last).
 */
export interface PartPlan {
  partSize: number;
  count: number;
  /** Expected size of part `n` (1-based). */
  sizeOf(n: number): number;
  /** Byte range [start, end) of part `n` in the file. */
  range(n: number): { start: number; end: number };
}

export function planParts(sizeBytes: number, partSize: number = UPLOAD.partSizeBytes): PartPlan {
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) throw new RangeError("sizeBytes must be a positive integer");
  if (!Number.isInteger(partSize) || partSize <= 0) throw new RangeError("partSize must be a positive integer");
  const count = Math.ceil(sizeBytes / partSize);
  const range = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > count) throw new RangeError(`Part ${n} is outside 1..${count}`);
    const start = (n - 1) * partSize;
    return { start, end: Math.min(start + partSize, sizeBytes) };
  };
  return {
    partSize,
    count,
    range,
    sizeOf: (n) => {
      const r = range(n);
      return r.end - r.start;
    },
  };
}
