import type { NextRequest } from "next/server";
import { isPlatformError } from "@vywal/shared";
import { getTikTokApi } from "@vywal/shared/server";
import { getApiContext, unauthorized } from "@/lib/context";
import { freshTikTokCredentials } from "@/lib/tiktok-session";

/**
 * GET /api/accounts/:id/creator-info: TikTok's creator_info, fetched fresh every time the composer
 * renders (TikTok's UX rules). Never cached. Returns no tokens.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  const { id } = await params;
  try {
    const creds = await freshTikTokCredentials(ctx, id);
    if (!creds) return Response.json({ error: "Account not found" }, { status: 404 });
    const info = await getTikTokApi().creatorInfo(creds.accessToken);
    return Response.json(info, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (isPlatformError(e)) {
      const status = e.type === "AUTH_EXPIRED" ? 401 : e.type === "RATE_LIMITED" ? 429 : 502;
      return Response.json({ errorType: e.type, error: e.message }, { status });
    }
    console.error("creator-info failed", { accountId: id });
    return Response.json({ errorType: "UNKNOWN", error: "Couldn't load your TikTok settings." }, { status: 500 });
  }
}
