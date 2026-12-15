import type { ZodError } from "zod";

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export function badRequest(error: ZodError | string) {
  const message = typeof error === "string" ? error : (error.issues[0]?.message ?? "Invalid request");
  return json({ error: message }, 400);
}

export const notFoundJson = (what = "Not found") => json({ error: what }, 404);

/**
 * Largest JSON body any route accepts. The biggest real one is a post with long captions for
 * several accounts, a few KB. A cap stops a huge body from being parsed and validated at all
 * (zod 3 has no fix for GHSA-mrhx-c7xc-m3w5; see docs/SECURITY.md).
 */
export const JSON_BODY_MAX_BYTES = 64 * 1024;

export const tooLarge = (what = "The request is too large.") => json({ error: what }, 413);

/** Reads at most `max` bytes; null if the body is bigger, so a huge upload is cut off early. */
export async function readLimited(request: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * The request's JSON body, read with a size cap. `value` is null when the body is empty or isn't
 * JSON, so the route's schema rejects it with its usual message.
 */
export async function readJson(
  request: Request,
  max = JSON_BODY_MAX_BYTES,
): Promise<{ tooLarge: true } | { tooLarge: false; value: unknown }> {
  const bytes = await readLimited(request, max);
  if (!bytes) return { tooLarge: true };
  try {
    return { tooLarge: false, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { tooLarge: false, value: null };
  }
}
