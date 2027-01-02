import { type NextRequest, NextResponse } from "next/server";
import { prisma, usersForCsv } from "@vywal/db";
import { currentAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";
import { csvCell } from "@/lib/waitlist";

/**
 * GET /admin/export/users?q=: the users table as CSV, with emails masked like the page shows them
 * (a full address only ever comes from a logged reveal, one at a time). Admins only: anyone else
 * gets the same 404 as a page that doesn't exist. Each download is in the audit log.
 */
export async function GET(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return new NextResponse("Not found", { status: 404 });
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 100) || undefined;
  const rows = await usersForCsv(prisma, q);
  await audit(admin, "export.users", { meta: { count: rows.length, search: Boolean(q) } });
  const header = ["Email (masked)", "Signed up", "Method", "Verified", "Plan", "Product updates", "Posts"];
  const lines = [
    header,
    ...rows.map((r) => [
      r.maskedEmail,
      r.signedUpAt,
      r.method,
      r.verified ? "yes" : "no",
      r.plan,
      r.productUpdates ? "on" : "off",
      String(r.posts),
    ]),
  ].map((cells) => cells.map((c) => csvCell(c)).join(","));
  return new NextResponse(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vywal-users-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
