import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/admin";
import { audit } from "@/lib/admin-audit";
import { listWaitlist, waitlistCsv } from "@/lib/waitlist";

/**
 * GET /admin/waitlist/export: the whole waitlist as CSV, for admins only. Anyone else gets the same
 * 404 as a page that doesn't exist. Never cached, never indexed.
 */
export async function GET() {
  const admin = await currentAdmin();
  if (!admin) return new NextResponse("Not found", { status: 404 });
  const rows = await listWaitlist();
  await audit(admin, "export.waitlist", { meta: { count: rows.length } });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(waitlistCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vywal-waitlist-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
