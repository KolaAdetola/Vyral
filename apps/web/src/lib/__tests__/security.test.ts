/** Request size caps and security headers (docs/SECURITY.md). */
import { describe, expect, it } from "vitest";
import { JSON_BODY_MAX_BYTES, readJson, readLimited } from "../http";
import { SECURITY_HEADERS } from "../security-headers";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/x", { method: "POST", body, headers });

/** A body sent in chunks with no Content-Length, as a client that lies about its size would. */
function streamed(chunks: number, size: number) {
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (sent++ >= chunks) return c.close();
      c.enqueue(new Uint8Array(size).fill(32));
    },
  });
  return new Request("http://localhost/api/x", { method: "POST", body: stream, duplex: "half" } as RequestInit);
}

describe("readJson", () => {
  it("parses a normal body", async () => {
    expect(await readJson(post(JSON.stringify({ a: 1 })))).toEqual({ tooLarge: false, value: { a: 1 } });
  });

  it("gives null for an empty or broken body, so the route's schema rejects it", async () => {
    expect(await readJson(post(""))).toEqual({ tooLarge: false, value: null });
    expect(await readJson(post("{nope"))).toEqual({ tooLarge: false, value: null });
  });

  it("refuses a body over the cap before parsing it", async () => {
    const huge = JSON.stringify({ partNumbers: Array.from({ length: 50_000 }, (_, i) => i) });
    expect(huge.length).toBeGreaterThan(JSON_BODY_MAX_BYTES);
    expect(await readJson(post(huge))).toEqual({ tooLarge: true });
  });

  it("refuses on a declared Content-Length alone", async () => {
    expect(await readJson(post("{}", { "content-length": String(JSON_BODY_MAX_BYTES + 1) }))).toEqual({ tooLarge: true });
  });

  it("stops reading a streamed body once it passes the cap", async () => {
    expect(await readLimited(streamed(100, 1024), 8 * 1024)).toBeNull();
    expect((await readLimited(streamed(4, 1024), 8 * 1024))?.length).toBe(4096);
  });
});

describe("security headers", () => {
  const h = Object.fromEntries(SECURITY_HEADERS.map(({ key, value }) => [key, value]));

  it("no other site can frame Vywal", () => {
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["X-Frame-Options"]).toBe("DENY");
  });

  it("doesn't restrict form targets, which would block the redirect to Google sign-in", () => {
    expect(h["Content-Security-Policy"]).not.toContain("form-action");
  });

  it("sets nosniff, a same-origin referrer and HTTPS only", () => {
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d{8}/);
  });
});
