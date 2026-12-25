import { NextResponse, type NextRequest } from "next/server";
import { isProduction } from "@vywal/shared/server";
import { getApiContext, hasRole } from "@/lib/context";
import { ConnectError } from "@/lib/connect-error";
import { emailIsVerified } from "@/lib/email-verified";
import { OAUTH_STATE_TTL_MS, YOUTUBE_STATE_COOKIE } from "@/lib/oauth-state";
import { startYouTubeConnect } from "@/lib/youtube-connect";

/** GET /api/oauth/youtube/start: begin connecting a YouTube channel for the signed-in workspace. */
export async function GET(request: NextRequest) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/app/accounts", request.url));
  if (!hasRole(ctx, "EDITOR")) {
    return NextResponse.redirect(new URL("/app/accounts?error=forbidden&platform=youtube", request.url));
  }
  if (!(await emailIsVerified(ctx.userId))) {
    return NextResponse.redirect(new URL("/app/accounts?error=unverified&platform=youtube", request.url));
  }

  try {
    const { state, url } = await startYouTubeConnect(ctx);
    const res = NextResponse.redirect(new URL(url, request.url));
    // Binds the state to this browser. Lax, so it comes back on Google's top-level redirect.
    res.cookies.set(YOUTUBE_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction(),
      path: "/api/oauth/youtube",
      maxAge: OAUTH_STATE_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    const code = e instanceof ConnectError ? e.code : "exchange";
    return NextResponse.redirect(new URL(`/app/accounts?error=${code}&platform=youtube`, request.url));
  }
}
