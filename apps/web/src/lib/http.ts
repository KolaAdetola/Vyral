import type { ZodError } from "zod";

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export function badRequest(error: ZodError | string) {
  const message = typeof error === "string" ? error : (error.issues[0]?.message ?? "Invalid request");
  return json({ error: message }, 400);
}

export const notFoundJson = (what = "Not found") => json({ error: what }, 404);
