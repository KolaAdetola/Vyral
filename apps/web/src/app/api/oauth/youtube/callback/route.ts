import { NextResponse, type NextRequest } from "next/server";
import { getApiContext } from "@/lib/context";
import { ConnectError } from "@/lib/connect-error";
import { YOUTUBE_STATE_COOKIE } from "@/lib/oauth-state";
import { completeYouTubeConnect } from "@/lib/youtube-connect";

/**
 * GET /api/oauth/youtube/callback: where Google (or the mock consent page) sends the browser back.
 * One code path for real and mock.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/app/accounts", request.url));

  let target: string;
  try {
    await completeYouTubeConnect(ctx, {
      code: params.get("code"),
      state: params.get("state"),
      cookieState: request.cookies.get(YOUTUBE_STATE_COOKIE)?.value,
      error: params.get("error"),
    });
    target = "/app/accounts?connected=youtube";
  } catch (e) {
    target = `/app/accounts?error=${e instanceof ConnectError ? e.code : "exchange"}&platform=youtube`;
  }
  const res = NextResponse.redirect(new URL(target, request.url));
  res.cookies.delete({ name: YOUTUBE_STATE_COOKIE, path: "/api/oauth/youtube" });
  return res;
}
