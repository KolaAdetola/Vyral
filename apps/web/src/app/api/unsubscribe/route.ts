import { NextResponse, type NextRequest } from "next/server";
import { prismaWaitlistStore, unsubscribe, unsubscribeSecret } from "@/lib/waitlist";

/**
 * POST /api/unsubscribe?id=...&t=...: RFC 8058 one-click unsubscribe, which Gmail and Yahoo call
 * from their own "Unsubscribe" button (the List-Unsubscribe header on waitlist and invite emails).
 * The signed id is the only credential. A GET does nothing, so a link scanner can't unsubscribe anyone.
 */
export async function POST(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const r = await unsubscribe(
    { store: prismaWaitlistStore, secret: () => unsubscribeSecret(), now: () => new Date() },
    q.get("id"),
    q.get("t"),
  );
  return new NextResponse(null, { status: r.ok ? 200 : 400, headers: { "Cache-Control": "no-store" } });
}

export function GET(request: NextRequest) {
  const to = new URL("/unsubscribe", request.url);
  for (const k of ["id", "t"]) {
    const v = request.nextUrl.searchParams.get(k);
    if (v) to.searchParams.set(k, v);
  }
  return NextResponse.redirect(to, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
