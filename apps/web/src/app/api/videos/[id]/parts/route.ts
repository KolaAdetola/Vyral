import { videoPartsSignSchema } from "@vywal/shared";
import { getApiContext, hasRole, forbidden, unauthorized } from "@/lib/context";
import { badRequest, json, readJson, tooLarge } from "@/lib/http";
import { listVideoParts, signVideoParts, uploadResponse } from "@/lib/videos";

type Params = { params: Promise<{ id: string }> };

/** GET /api/videos/:id/parts: which parts are already stored, so a resumed upload skips them. */
export async function GET(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const { id } = await params;
  const { body, status } = uploadResponse(await listVideoParts(ctx, id));
  return json(body, status);
}

/** POST /api/videos/:id/parts: signed PUT URLs for a small batch of parts. */
export async function POST(request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return unauthorized();
  if (!hasRole(ctx, "EDITOR")) return forbidden();
  const input = await readJson(request);
  if (input.tooLarge) return tooLarge();
  const parsed = videoPartsSignSchema.safeParse(input.value);
  if (!parsed.success) return badRequest(parsed.error);
  const { id } = await params;
  const { body, status } = uploadResponse(await signVideoParts(ctx, id, parsed.data));
  return json(body, status);
}
