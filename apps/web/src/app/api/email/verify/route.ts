import { NextResponse, type NextRequest } from "next/server";
import { defaultAuthDeps, verifyEmail } from "@/lib/password-auth";

/**
 * GET /api/email/verify?token=...: the link in the verify email. Redeems the single-use token, then
 * sends the browser to log in. The token is never logged; the redirect drops it from the URL.
 */
export async function GET(request: NextRequest) {
  const result = await verifyEmail(defaultAuthDeps(), request.nextUrl.searchParams.get("token"));
  const to = new URL("/login", request.url);
  to.searchParams.set(result.ok ? "verified" : "verify", result.ok ? "1" : "expired");
  return NextResponse.redirect(to, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
