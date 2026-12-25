import { describe, expect, it, vi } from "vitest";
import { YouTubeAdapter, mapYouTubeError } from "../adapters/youtube";

const reason = (r: string) => ({ error: { errors: [{ reason: r }] } });

describe("mapYouTubeError", () => {
  it.each([
    [401, undefined, "AUTH_EXPIRED"],
    [400, { error: "invalid_grant" }, "AUTH_EXPIRED"],
    [403, reason("forbidden"), "AUTH_EXPIRED"],
    [403, reason("quotaExceeded"), "RATE_LIMITED"],
    [403, reason("rateLimitExceeded"), "RATE_LIMITED"],
    [400, reason("uploadLimitExceeded"), "RATE_LIMITED"],
    [429, undefined, "RATE_LIMITED"],
    [400, reason("invalidTitle"), "INVALID_MEDIA"],
    [503, undefined, "PLATFORM_DOWN"],
    [418, undefined, "UNKNOWN"],
  ] as const)("%i %j -> %s", (status, body, type) => {
    expect(mapYouTubeError(status, body).type).toBe(type);
  });

  it("keeps retry-after and never uses the platform's message", () => {
    const e = mapYouTubeError(429, { error: { code: 429, errors: [{ reason: "x" }] } }, "120");
    expect(e.retryAfterSec).toBe(120);
    expect(e.retryable).toBe(true);
  });
});

describe("YouTubeAdapter.publish", () => {
  const input = {
    target: {
      postTargetId: "t",
      idempotencyKey: "k",
      title: "My clip",
      caption: "hello",
      platformOptions: { privacyStatus: "private", madeForKids: false },
    },
    video: { signedUrl: "https://r2.example/v.mp4?sig", mimeType: "video/mp4", sizeBytes: 3, durationSec: 5 },
    account: { socialAccountId: "a", externalAccountId: "UC1", accessToken: "ya29.secret" },
  };

  it("opens a private resumable session and streams the R2 body into it", async () => {
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3]));
        c.close();
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { location: "https://upload/session" } }))
      .mockResolvedValueOnce(new Response(stream, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ id: "vid123" }));
    const adapter = new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock });

    const result = await adapter.publish(input);

    expect(result).toEqual({ externalPostId: "vid123", externalPostUrl: "https://www.youtube.com/watch?v=vid123" });
    const meta = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(meta.status.privacyStatus).toBe("private");
    const put = fetchMock.mock.calls[2]!;
    expect(put[0]).toBe("https://upload/session");
    // The R2 response body is passed through as a stream, not buffered.
    expect(put[1].body).toBeInstanceOf(ReadableStream);
    expect(put[1].headers["Content-Length"]).toBe("3");
  });

  const session = () =>
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { location: "https://upload/session" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
      .mockResolvedValueOnce(Response.json({ id: "vid123" }));
  const publicInput = { ...input, target: { ...input.target, platformOptions: { privacyStatus: "public", madeForKids: true } } };

  it("sends tags and category only when the user set them", async () => {
    const plain = session();
    await new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: plain }).publish(input);
    expect(JSON.parse(plain.mock.calls[0]![1].body).snippet).toEqual({ title: "My clip", description: "hello" });

    const tagged = session();
    const withTags = {
      ...input,
      target: { ...input.target, platformOptions: { ...input.target.platformOptions, tags: ["jollof", "street food"], categoryId: "26" } },
    };
    await new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: tagged }).publish(withTags);
    expect(JSON.parse(tagged.mock.calls[0]![1].body).snippet).toEqual({
      title: "My clip",
      description: "hello",
      tags: ["jollof", "street food"],
      categoryId: "26",
    });
  });

  it("stays private before the audit, even when the user chose public", async () => {
    const fetchMock = session();
    await new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock }).publish(publicInput);
    const meta = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(meta.status).toEqual({ privacyStatus: "private", selfDeclaredMadeForKids: true });
  });

  it("uses the chosen visibility once the audit has passed", async () => {
    const fetchMock = session();
    await new YouTubeAdapter({ clientId: "c", clientSecret: "s", auditPassed: true, fetch: fetchMock }).publish(publicInput);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).status.privacyStatus).toBe("public");
  });

  it("passes the creator's made-for-kids answer through", async () => {
    const fetchMock = session();
    const no = { ...input, target: { ...input.target, platformOptions: { privacyStatus: "public", madeForKids: false } } };
    await new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock }).publish(no);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).status.selfDeclaredMadeForKids).toBe(false);
  });

  it("refuses to upload without a made-for-kids answer, and calls nothing", async () => {
    const fetchMock = vi.fn();
    const missing = { ...input, target: { ...input.target, platformOptions: { privacyStatus: "public" } } };
    const err = await new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock }).publish(missing).catch((e) => e);
    expect(err).toMatchObject({ type: "INVALID_MEDIA" });
    expect(err.message).toContain("made for kids");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a missing R2 object to INVALID_MEDIA", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { location: "https://upload/session" } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const adapter = new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock });
    await expect(adapter.publish(input)).rejects.toMatchObject({ type: "INVALID_MEDIA" });
  });

  it("maps network failures to PLATFORM_DOWN", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const adapter = new YouTubeAdapter({ clientId: "c", clientSecret: "s", fetch: fetchMock });
    await expect(adapter.publish(input)).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
  });
});
