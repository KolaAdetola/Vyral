import { NextResponse, type NextRequest } from "next/server";
import { getApiContext } from "@/lib/context";
import { TIKTOK_STATE_COOKIE } from "@/lib/oauth-state";
import { ConnectError } from "@/lib/connect-error";
import { completeTikTokConnect } from "@/lib/tiktok-connect";

/**
 * GET /api/oauth/tiktok/callback: where TikTok (or the mock consent page) sends the browser back.
 * One code path for real and mock.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/app/accounts", request.url));

  let target: string;
  try {
    await completeTikTokConnect(ctx, {
      code: params.get("code"),
      state: params.get("state"),
      cookieState: request.cookies.get(TIKTOK_STATE_COOKIE)?.value,
      error: params.get("error"),
    });
    target = "/app/accounts?connected=tiktok";
  } catch (e) {
    target = `/app/accounts?error=${e instanceof ConnectError ? e.code : "exchange"}`;
  }
  const res = NextResponse.redirect(new URL(target, request.url));
  res.cookies.delete({ name: TIKTOK_STATE_COOKIE, path: "/api/oauth/tiktok" });
  return res;
}
