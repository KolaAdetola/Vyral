/**
 * The caller's IP, for rate limiting only (it is hashed before it is stored). On Vercel the first
 * x-forwarded-for entry is set by the platform and can't be forged by the client; elsewhere
 * x-real-ip, then a shared "unknown" bucket (local dev).
 */
export function clientIp(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
