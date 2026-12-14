/** Small display formatters shared by the screens. Pure, so they're unit-tested. */

/** 52 → "0:52", 61 → "1:01". */
export const fmtDuration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** 32_100_000 → "30.6 MB" (binary megabytes, as the upload limit is counted). */
export const fmtSize = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** "14 Dec". The date is shown in the server's locale-neutral English format. */
export const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
