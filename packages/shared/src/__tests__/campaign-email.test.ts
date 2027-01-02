/**
 * Admin campaign emails: the shared schema (used by the Compose form and the server) and the email
 * built from it (used by the browser preview, the test send and the worker), so all three match.
 */
import { describe, expect, it } from "vitest";
import { buildCampaignEmail, campaignReason, CAMPAIGN_SENDER } from "../campaign-email";
import { campaignAudienceSchema, emailCampaignSchema, emailParagraphs } from "../schemas";
import { emailCampaignSchema as fromIndex } from "../index";
import { emailDailyCap, emailSendRate } from "../queue";

const base = { audience: "WAITLIST_ALL", template: "ANNOUNCEMENT", subject: "Vywal is live", preheader: "", body: "Hello." };
const ok = (v: object) => emailCampaignSchema.safeParse({ ...base, ...v }).success;

describe("emailCampaignSchema", () => {
  it("accepts a plain announcement, and is the one exported from the package", () => {
    expect(ok({})).toBe(true);
    expect(fromIndex).toBe(emailCampaignSchema);
  });

  it("needs a subject and a body within their limits", () => {
    expect(ok({ subject: "" })).toBe(false);
    expect(ok({ subject: "x".repeat(121) })).toBe(false);
    expect(ok({ body: "" })).toBe(false);
    expect(ok({ body: "x".repeat(5001) })).toBe(false);
    expect(ok({ body: Array.from({ length: 21 }, (_, i) => `Paragraph ${i}`).join("\n\n") })).toBe(false);
  });

  it("takes a button as a label with an https link, or neither", () => {
    expect(ok({ buttonLabel: "Open", buttonUrl: "https://vywal.example/app" })).toBe(true);
    expect(ok({ buttonLabel: "Open", buttonUrl: "http://vywal.example/app" })).toBe(false);
    expect(ok({ buttonLabel: "Open", buttonUrl: "javascript:alert(1)" })).toBe(false);
    expect(ok({ buttonLabel: "Open" })).toBe(false);
    expect(ok({ buttonUrl: "https://vywal.example/app" })).toBe(false);
    expect(ok({ template: "PLAIN", buttonLabel: "Open", buttonUrl: "https://vywal.example/app" })).toBe(false);
  });

  it("allows a beta invite only to waitlist audiences or a single waitlist address", () => {
    expect(ok({ template: "BETA_INVITE", audience: "WAITLIST_NOT_INVITED" })).toBe(true);
    expect(ok({ template: "BETA_INVITE", audience: "SELECTED_WAITLIST", selectedIds: ["w1"] })).toBe(true);
    expect(ok({ template: "BETA_INVITE", audience: "SINGLE", singleEmail: "ada@example.com" })).toBe(true);
    expect(ok({ template: "BETA_INVITE", audience: "PRODUCT_UPDATES" })).toBe(false);
  });

  it("needs the address for a single email and the rows for a selection", () => {
    expect(ok({ audience: "SINGLE" })).toBe(false);
    expect(ok({ audience: "SINGLE", singleEmail: "not-an-email" })).toBe(false);
    expect(ok({ audience: "SELECTED_WAITLIST" })).toBe(false);
    expect(ok({ audience: "SELECTED_WAITLIST", selectedIds: [] })).toBe(false);
  });

  it("refuses unknown audiences and templates", () => {
    expect(ok({ audience: "EVERYONE" })).toBe(false);
    expect(ok({ template: "HTML" })).toBe(false);
  });

  it("the audience-only schema checks the same audience fields", () => {
    expect(campaignAudienceSchema.safeParse({ audience: "PRODUCT_UPDATES" }).success).toBe(true);
    expect(campaignAudienceSchema.safeParse({ audience: "SINGLE" }).success).toBe(false);
  });
});

describe("emailParagraphs", () => {
  it("splits on blank lines and joins wrapped lines", () => {
    expect(emailParagraphs("One\nstill one.\n\n\n  Two  \r\n\r\nThree")).toEqual(["One still one.", "Two", "Three"]);
    expect(emailParagraphs("  \n\n ")).toEqual([]);
  });
});

describe("buildCampaignEmail", () => {
  const render = {
    baseUrl: "https://vywal.example",
    unsubscribe: "https://vywal.example/unsubscribe?id=w1&t=sig",
    reason: campaignReason("WAITLIST"),
  };

  it("has the sender, the reason and an unsubscribe link in both versions, and escapes the admin's text", () => {
    const m = buildCampaignEmail({ ...base, template: "ANNOUNCEMENT", body: "Hi <b>there</b> & welcome." } as never, render);
    for (const part of [m.html, m.text]) {
      expect(part).toContain(CAMPAIGN_SENDER);
      expect(part).toContain("because you joined the Vywal waitlist");
    }
    expect(m.html).toContain("https://vywal.example/unsubscribe?id=w1&amp;t=sig");
    expect(m.text).toContain("Unsubscribe: https://vywal.example/unsubscribe?id=w1&t=sig");
    expect(m.html).toContain("Hi &lt;b&gt;there&lt;/b&gt; &amp; welcome.");
    expect(m.html).not.toContain("<b>there</b>");
  });

  it("keeps the dark layout with the colour on the button link", () => {
    const m = buildCampaignEmail({ ...base, buttonLabel: "Open Vywal", buttonUrl: "https://vywal.example/app" } as never, render);
    expect(m.html).toMatch(/background:#131517/i);
    expect(m.html).toMatch(/<a href="https:\/\/vywal\.example\/app" style="[^"]*color:#131517/i);
    expect(m.link).toBe("https://vywal.example/app");
  });

  it("a beta invite gets the person's own invite link and a note", () => {
    const m = buildCampaignEmail({ ...base, template: "BETA_INVITE" } as never, {
      ...render,
      inviteLink: "https://vywal.example/login?invite=ABC",
    });
    expect(m.html).toContain("https://vywal.example/login?invite=ABC");
    expect(m.html).toContain("Create my account");
    expect(m.text).toContain("The link works once.");
  });

  it("names the right reason for each kind of recipient", () => {
    expect(campaignReason("USER")).toContain("turned on product updates");
    expect(campaignReason("USER", true)).toContain("Vywal admin");
  });
});

describe("campaign env settings", () => {
  it("default to 90 emails a day at 2 a second, and ignore nonsense", () => {
    expect(emailDailyCap({})).toBe(90);
    expect(emailDailyCap({ EMAIL_DAILY_CAP: "40" })).toBe(40);
    expect(emailDailyCap({ EMAIL_DAILY_CAP: "lots" })).toBe(90);
    expect(emailSendRate({})).toBe(2);
    expect(emailSendRate({ EMAIL_SEND_RATE: "1" })).toBe(1);
    expect(emailSendRate({ EMAIL_SEND_RATE: "500" })).toBe(10);
  });
});
