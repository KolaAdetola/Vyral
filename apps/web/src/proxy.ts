/**
 * Cheap gates in front of the app.
 *  - /app/* and /welcome: no Auth.js session cookie means straight to /login. This is only a fast
 *    redirect, not authorisation; every page and route still resolves the user and workspace through
 *    getCurrentContext() / getApiContext() (src/lib/context.ts).
 *  - /admin/*: anyone who isn't a signed-in admin gets the app's 404 page with a 404 status, as if
 *    the page didn't exist (src/lib/admin-gate.ts). Admin pages check again on the server.
 */
import { NextResponse, type NextRequest } from "next/server";
import { requestIsAdmin } from "./lib/admin-gate";

const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/admin" || path.startsWith("/admin/")) {
    if (await requestIsAdmin(request)) return NextResponse.next();
    // Rewriting to a path with no page renders the app's not-found page with a 404 status.
    return NextResponse.rewrite(new URL("/_admin-not-found", request.url), { status: 404 });
  }
  const signedIn = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (signedIn) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", path);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/app/:path*", "/welcome", "/admin", "/admin/:path*"] };
