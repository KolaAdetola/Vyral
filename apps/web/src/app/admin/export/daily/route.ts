import { type NextRequest, NextResponse } from "next/server";
import { dailyRows } from "@vywal/db";
import { currentAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";
import { adminStats, parseRange } from "@/lib/admin-data";
import { csvCell } from "@/lib/waitlist";

/**
 * GET /admin/export/daily?range=30d: the admin page's daily numbers (new users, waitlist joins,
 * posts, published and failed targets per Lagos day) as CSV. Counts only. Admins only: anyone
 * else gets the same 404 as a page that doesn't exist.
 */
export async function GET(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return new NextResponse("Not found", { status: 404 });
  const range = parseRange(request.nextUrl.searchParams.get("range"));
  const rows = dailyRows(await adminStats(range));
  await audit(admin, "export.daily", { meta: { range, count: rows.length } });
  const header = ["Day (Lagos)", "New users", "Waitlist joins", "Posts", "Targets published", "Targets failed"];
  const lines = [header, ...rows.map((r) => [r.day, r.newUsers, r.waitlistJoins, r.posts, r.published, r.failed])].map((cells) =>
    cells.map((c) => csvCell(String(c))).join(","),
  );
  return new NextResponse(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vywal-daily-${range}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
