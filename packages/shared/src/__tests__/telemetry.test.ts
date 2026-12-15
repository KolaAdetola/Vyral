import { describe, expect, it } from "vitest";
import { redactText, scrubBreadcrumb, scrubEvent, scrubSpan, sentryEnvironment, stripQuery } from "../telemetry";

const GOOGLE = "ya29.a0AfB_byC-secret-access";
const REFRESH = "1//0gLongRefreshTokenValue-abcdefghijkl";
const TIKTOK = "act.example12345!6789.va";

describe("stripQuery", () => {
  it("drops the query and fragment", () => {
    expect(stripQuery(`https://oauth2.googleapis.com/revoke?token=${GOOGLE}`)).toBe("https://oauth2.googleapis.com/revoke");
    expect(stripQuery("/app/accounts#top")).toBe("/app/accounts");
    expect(stripQuery("/app")).toBe("/app");
  });
});

describe("redactText", () => {
  it("removes token shapes and URL queries from free text", () => {
    const out = redactText(
      `revoke failed for https://oauth2.googleapis.com/revoke?token=${GOOGLE} with Bearer ${GOOGLE}, refresh ${REFRESH}, tiktok ${TIKTOK}`,
    );
    expect(out).not.toContain(GOOGLE);
    expect(out).not.toContain(REFRESH);
    expect(out).not.toContain(TIKTOK);
    expect(out).toContain("https://oauth2.googleapis.com/revoke");
  });

  it("removes signed storage URL parameters", () => {
    const out = redactText("PUT https://r2.example/ws/a/v.mp4?X-Amz-Signature=abc123&X-Amz-Credential=key failed");
    expect(out).toBe("PUT https://r2.example/ws/a/v.mp4 failed");
  });
});

describe("scrubEvent", () => {
  it("drops cookies, bodies, auth headers and the query string from the request", () => {
    const out = scrubEvent({
      request: {
        url: "https://vywal.app/api/oauth/youtube/callback?code=4/abc&state=xyz",
        query_string: "code=4/abc&state=xyz",
        cookies: { "authjs.session-token": "jwt" },
        headers: { authorization: `Bearer ${GOOGLE}`, cookie: "a=b", "user-agent": "Mozilla/5.0" },
        data: { accessToken: GOOGLE },
      },
    });
    expect(out.request).toEqual({ url: "https://vywal.app/api/oauth/youtube/callback", headers: { "user-agent": "Mozilla/5.0" } });
  });

  it("keeps only the user id", () => {
    expect(scrubEvent({ user: { id: "u1", email: "kola@example.com", ip_address: "1.2.3.4" } }).user).toEqual({ id: "u1" });
  });

  it("redacts secret keys and token strings anywhere, including exception messages and span data", () => {
    const out = scrubEvent({
      extra: { accessToken: GOOGLE, encryptedRefreshToken: "enc", platform: "YOUTUBE", nested: { client_secret: "s" } },
      exception: { values: [{ type: "Error", value: `invalid_grant for ${REFRESH}` }] },
      spans: [{ description: `GET https://open.tiktokapis.com/v2/user/info/?access_token=${TIKTOK}`, data: { url: `https://x.y/z?sig=1` } }],
    });
    const text = JSON.stringify(out);
    for (const secret of [GOOGLE, REFRESH, TIKTOK, '"enc"', '"s"', "sig=1"]) expect(text).not.toContain(secret);
    expect(out.extra).toMatchObject({ platform: "YOUTUBE", accessToken: "[redacted]" });
  });

  it("scrubs breadcrumbs: bodies dropped, URLs without queries", () => {
    const crumb = scrubBreadcrumb({
      message: `fetch ${GOOGLE}`,
      data: { url: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc", method: "PUT", request_body: "bytes", response_body: "{}" },
    });
    expect(crumb.message).toBe("fetch [redacted]");
    expect(crumb.data).toEqual({ url: "https://www.googleapis.com/upload/youtube/v3/videos", method: "PUT" });
  });

  it("navigation crumbs keep the path but not the query", () => {
    expect(scrubBreadcrumb({ data: { from: "/app/accounts?error=denied", to: "/app?x=1" } }).data).toEqual({ from: "/app/accounts", to: "/app" });
  });
});

describe("sentryEnvironment", () => {
  it("prefers an explicit name, then the deploy stage", () => {
    expect(sentryEnvironment({ SENTRY_ENVIRONMENT: "staging", VERCEL_ENV: "production" })).toBe("staging");
    expect(sentryEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe("preview");
    expect(sentryEnvironment({})).toBe("development");
  });
});

describe("scrubSpan", () => {
  it("keeps the span's shape but drops URL queries and secret attributes", () => {
    const span = {
      span_id: "abc",
      trace_id: "def",
      name: "upload.video",
      attributes: { mbps: 4, outcome: "ok", "http.url": "https://r2.example/v.mp4?X-Amz-Signature=s", authorization: "Bearer x" },
    };
    expect(scrubSpan(span)).toEqual({
      span_id: "abc",
      trace_id: "def",
      name: "upload.video",
      attributes: { mbps: 4, outcome: "ok", "http.url": "https://r2.example/v.mp4", authorization: "[redacted]" },
    });
  });
});
