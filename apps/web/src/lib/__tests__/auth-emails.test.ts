import { describe, expect, it } from "vitest";
import { accountExistsMessage, resetPasswordMessage, verifyEmailMessage } from "../auth-emails";

const base = "https://vywal.test";
const verifyLink = `${base}/api/email/verify?token=abc_DEF-123`;

describe("auth emails", () => {
  it("puts the link in the button, the copy-paste fallback and the text version", () => {
    const m = verifyEmailMessage("ada@example.com", "Ada", verifyLink);
    expect(m.subject).toBe("Verify your email for Vywal");
    expect(m.link).toBe(verifyLink);
    expect(m.html.match(/href="https:\/\/vywal\.test\/api\/email\/verify\?token=abc_DEF-123"/g)).toHaveLength(2);
    expect(m.text).toContain(`Verify my email:\n${verifyLink}`);
    expect(m.text).toContain("Hi Ada,");
    expect(m.text).toContain("expires in 24 hours");
  });

  it("builds the wordmark and mark from the link's own site", () => {
    const m = resetPasswordMessage("ada@example.com", `${base}/reset-password?token=t`);
    expect(m.html).toContain(`src="${base}/brand/vywal-mark-email.png"`);
    expect(m.html).toContain(`<a href="${base}"`);
    expect(m.text).toContain("© 2026 Vywal · vywal.test");
    expect(m.text).toContain("expires in 1 hour");
  });

  it("escapes the user's name so it can't inject markup", () => {
    const m = verifyEmailMessage("ada@example.com", `<img src=x onerror="alert(1)">`, verifyLink);
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("Hi &lt;img src=x onerror=&quot;alert(1)&quot;&gt;,");
  });

  it("links log in inline and keeps both links in the text version", () => {
    const m = accountExistsMessage("ada@example.com", `${base}/login`, `${base}/login?mode=forgot`);
    expect(m.html).toContain(`href="${base}/login"`);
    expect(m.text).toContain(`log in (${base}/login)`);
    expect(m.text).toContain(`Set a new password:\n${base}/login?mode=forgot`);
  });

  it("says \"Hi,\" when the name is unknown", () => {
    const m = verifyEmailMessage("ada@example.com", null, verifyLink);
    expect(m.text).toContain("Hi,");
    expect(m.html).not.toContain("<script");
  });
});
