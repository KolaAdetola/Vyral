/**
 * Security headers on every response, set in next.config.ts (docs/SECURITY.md).
 * - Nothing may frame Vywal (`frame-ancestors 'none'`, plus X-Frame-Options for old browsers), so
 *   another site can't overlay it and trick a click on Delete account, Disconnect or Publish.
 * - Referrer-Policy keeps paths and queries (OAuth codes, signed links) inside Vywal.
 * - No camera, microphone or location: the upload screen only reads the file the user picks.
 * - No `form-action`: Chrome applies it to the redirect after a form post, and sign-in redirects
 *   to Google. A full script CSP comes later; Next's inline scripts need nonces, which turns off
 *   static pages.
 */
export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];
