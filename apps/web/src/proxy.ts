/**
 * Cheap gate for /app/*: no Auth.js session cookie means straight to /login. This is only a fast
 * redirect, not authorisation; every page and route still resolves the user and workspace through
 * getCurrentContext() / getApiContext() (src/lib/context.ts).
 */
import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function proxy(request: NextRequest) {
  const signedIn = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (signedIn) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/app/:path*", "/welcome"] };
