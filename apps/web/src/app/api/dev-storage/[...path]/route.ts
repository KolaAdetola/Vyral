/**
 * DEV ONLY: the local stand-in for R2's signed URLs (docs/NO_COST_MODE.md).
 *   PUT /api/dev-storage/parts/<uploadId>/<partNumber>?exp&sig   upload one part, returns its ETag
 *   GET /api/dev-storage/objects/<key>?exp&sig                    read an object
 * Returns 404 unless STORAGE_DRIVER=local outside production. Every request needs a valid,
 * unexpired HMAC token; the logic lives in @vywal/shared/server so it is unit-tested.
 */
import { getLocalStorage } from "@vywal/shared/server";

// Typed by hand: CI typechecks without `next typegen`, so RouteContext isn't available there.
type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, ctx: Context) {
  // Read the request first so Cache Components never prerenders this route.
  const { path } = await ctx.params;
  const storage = getLocalStorage();
  if (!storage) return new Response(null, { status: 404 });
  return storage.handleRequest(request, path);
}

export const GET = handle;
export const PUT = handle;
