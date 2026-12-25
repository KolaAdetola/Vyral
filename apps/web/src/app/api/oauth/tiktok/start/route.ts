import { NextResponse, type NextRequest } from "next/server";
import { isProduction } from "@vywal/shared/server";
import { getApiContext, hasRole } from "@/lib/context";
import { TIKTOK_STATE_COOKIE, OAUTH_STATE_TTL_MS } from "@/lib/oauth-state";
import { ConnectError } from "@/lib/connect-error";
import { emailIsVerified } from "@/lib/email-verified";
import { startTikTokConnect } from "@/lib/tiktok-connect";

/** GET /api/oauth/tiktok/start: begin connecting TikTok for the signed-in workspace. */
export async function GET(request: NextRequest) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/app/accounts", request.url));
  if (!hasRole(ctx, "EDITOR")) return NextResponse.redirect(new URL("/app/accounts?error=forbidden", request.url));
  if (!(await emailIsVerified(ctx.userId))) return NextResponse.redirect(new URL("/app/accounts?error=unverified", request.url));

  try {
    const { state, url } = await startTikTokConnect(ctx);
    const res = NextResponse.redirect(new URL(url, request.url));
    // Binds the state to this browser. Lax, so it comes back on TikTok's top-level redirect.
    res.cookies.set(TIKTOK_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction(),
      path: "/api/oauth/tiktok",
      maxAge: OAUTH_STATE_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    const code = e instanceof ConnectError ? e.code : "exchange";
    return NextResponse.redirect(new URL(`/app/accounts?error=${code}`, request.url));
  }
}
