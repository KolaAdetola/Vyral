import { describe, expect, it, vi } from "vitest";
import { appBaseUrl, EmailConfigError, getEmailDriver, mockEmailDriver, resendDriver } from "../email";

const message = { to: "ada@example.com", subject: "Verify", text: "t", html: "<p>h</p>", link: "https://vywal.test/x?token=abc" };

describe("getEmailDriver", () => {
  it("is the mock with no key outside production", () => {
    expect(getEmailDriver({ NODE_ENV: "development" }).name).toBe("mock");
  });
  it("refuses the mock in production", () => {
    expect(() => getEmailDriver({ NODE_ENV: "production" })).toThrow(EmailConfigError);
  });
  it("is Resend whenever a key is set, and needs EMAIL_FROM", () => {
    expect(getEmailDriver({ RESEND_API_KEY: "re_test", EMAIL_FROM: "Vywal <hi@vywal.test>", NODE_ENV: "production" }).name).toBe("resend");
    expect(() => getEmailDriver({ RESEND_API_KEY: "re_test" })).toThrow(/EMAIL_FROM/);
  });
});

describe("mock driver", () => {
  it("prints the link for local testing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await mockEmailDriver.send(message);
    expect(info.mock.calls[0]![0]).toContain(message.link);
    info.mockRestore();
  });
});

describe("resend driver", () => {
  it("posts to Resend's API with the key as a bearer token", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await resendDriver("re_test", "Vywal <hi@vywal.test>", fetchImpl as unknown as typeof fetch).send(message);
    const [url, init] = fetchImpl.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(String(init.body))).toMatchObject({ from: "Vywal <hi@vywal.test>", to: ["ada@example.com"], subject: "Verify" });
  });
  it("fails with the status only, never the response body or the key", async () => {
    const fetchImpl = async () => new Response('{"message":"ada@example.com is not allowed"}', { status: 422 });
    const err = await resendDriver("re_secret", "x@vywal.test", fetchImpl as unknown as typeof fetch)
      .send(message)
      .catch((e: Error) => e);
    expect((err as Error).message).toBe("Resend refused the email (HTTP 422)");
  });
});

describe("appBaseUrl", () => {
  it("prefers APP_URL, without a trailing slash", () => {
    expect(appBaseUrl({ APP_URL: "https://vywal.xyz/", NODE_ENV: "production" })).toBe("https://vywal.xyz");
  });
  it("falls back to Vercel's production domain", () => {
    expect(appBaseUrl({ VERCEL_PROJECT_PRODUCTION_URL: "vywal.xyz", NODE_ENV: "production" })).toBe("https://vywal.xyz");
  });
  it("refuses to guess in production, and uses localhost in development", () => {
    expect(() => appBaseUrl({ NODE_ENV: "production" })).toThrow(EmailConfigError);
    expect(appBaseUrl({})).toBe("http://localhost:3000");
  });
});
