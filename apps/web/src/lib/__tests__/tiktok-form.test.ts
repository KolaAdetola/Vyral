import { describe, expect, it } from "vitest";
import type { CreatorInfo } from "@vywal/shared";
import { EMPTY_TIKTOK_FORM, PRIVATE_ONLY_REASON, publishChecklist, updateTikTokForm, viewTikTokForm, type TikTokFormValues } from "../tiktok-form";

const creator: CreatorInfo = {
  nickname: "mock_creator",
  privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: true,
  maxVideoDurationSec: 600,
  canPostNow: true,
};
const ready: TikTokFormValues = { ...EMPTY_TIKTOK_FORM, privacyLevel: "SELF_ONLY", userConsented: true };
const view = (v: TikTokFormValues, caption = "hi", duration: number | null = 30, c = creator) => viewTikTokForm(v, c, caption, duration);

describe("TikTok composer rules", () => {
  it("starts with no privacy chosen, every box unticked, disclosure off and no consent", () => {
    expect(EMPTY_TIKTOK_FORM).toEqual({
      privacyLevel: "",
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialContent: false,
      yourBrand: false,
      brandedContent: false,
      userConsented: false,
    });
    expect(view(EMPTY_TIKTOK_FORM).canPublish).toBe(false);
  });

  it("offers only the creator's privacy options, with readable labels", () => {
    expect(view(EMPTY_TIKTOK_FORM).privacyOptions.map((o) => o.label)).toEqual(["Everyone", "Friends", "Only me"]);
  });

  it("greys out interactions the creator turned off", () => {
    expect(view(EMPTY_TIKTOK_FORM).interactions.find((i) => i.key === "allowStitch")!.disabled).toBe(true);
    expect(view(EMPTY_TIKTOK_FORM).interactions.find((i) => i.key === "allowComment")!.disabled).toBe(false);
  });

  it("needs a privacy choice AND consent before Publish", () => {
    expect(view({ ...ready, privacyLevel: "" }).canPublish).toBe(false);
    expect(view({ ...ready, userConsented: false }).canPublish).toBe(false);
    expect(view(ready).canPublish).toBe(true);
  });

  it("disclosure on needs at least one choice, and says so", () => {
    const v = view(updateTikTokForm(ready, { commercialContent: true }));
    expect(v.needsDisclosureChoice).toBe(true);
    expect(v.canPublish).toBe(false);
    expect(v.disclosureHint).toMatch(/yourself, a third party, or both/);
  });

  it("Your brand -> 'Promotional content'; Branded content -> 'Paid partnership' + Branded Content Policy", () => {
    const brand = view(updateTikTokForm(ready, { commercialContent: true, yourBrand: true }));
    expect(brand.declaration).toMatch(/Promotional content/);
    expect(brand.consent.text).toBe("By posting, you agree to TikTok's Music Usage Confirmation.");

    const branded = view(updateTikTokForm({ ...ready, privacyLevel: "PUBLIC_TO_EVERYONE" }, { commercialContent: true, brandedContent: true }));
    expect(branded.declaration).toMatch(/Paid partnership/);
    expect(branded.consent.text).toMatch(/Branded Content Policy and Music Usage Confirmation/);
    expect(branded.consent.links.map((l) => l.label)).toEqual(["Branded Content Policy", "Music Usage Confirmation"]);
  });

  it("branded content can't be private: 'Only me' is disabled with a reason, and cleared if chosen", () => {
    const next = updateTikTokForm(ready, { commercialContent: true, brandedContent: true });
    expect(next.privacyLevel).toBe("");
    const only = view(next).privacyOptions.find((o) => o.value === "SELF_ONLY")!;
    expect(only.disabled).toBe(true);
    expect(only.reason).toMatch(/can't be set to private/);
  });

  it("turning disclosure off clears both choices", () => {
    const on = updateTikTokForm(ready, { commercialContent: true, yourBrand: true, brandedContent: true });
    expect(updateTikTokForm(on, { commercialContent: false })).toMatchObject({ yourBrand: false, brandedContent: false });
  });

  it("counts the caption against 2200 and blocks longer ones", () => {
    expect(view(ready, "x".repeat(2200)).captionCount).toBe("2200/2200");
    expect(view(ready, "x".repeat(2201)).canPublish).toBe(false);
  });

  it("blocks videos longer than the creator may post, and creators who can't post now", () => {
    expect(view(ready, "hi", 601).canPublish).toBe(false);
    expect(view(ready, "hi", 30, { ...creator, canPostNow: false }).canPublish).toBe(false);
    expect(view(ready, "hi", null).canPublish).toBe(false);
  });
});

describe("publish checklist (the composer's Open issues list)", () => {
  const opts = { hasVideo: true, hasAccount: true };

  it("asks for a video and an account before anything else", () => {
    expect(publishChecklist(EMPTY_TIKTOK_FORM, null, { hasVideo: false, hasAccount: false })).toEqual([
      "Choose or upload a video.",
      "Pick a TikTok account.",
    ]);
  });

  it("lists privacy and consent on a fresh form, because neither has a default", () => {
    const items = publishChecklist(EMPTY_TIKTOK_FORM, view(EMPTY_TIKTOK_FORM), opts);
    expect(items).toEqual(["Choose who can view this video.", "Agree to TikTok's terms above the Publish button."]);
  });

  it("asks for a disclosure choice once the toggle is on", () => {
    const v = updateTikTokForm(ready, { commercialContent: true });
    expect(publishChecklist(v, view(v), opts)).toContain("Choose Your brand, Branded content, or both.");
  });

  it("includes the creator's limits, such as a video that is too long", () => {
    const items = publishChecklist(ready, view(ready, "hi", 900), opts);
    expect(items).toContain("This account can post videos up to 600 seconds.");
  });

  it("is empty exactly when Publish is allowed", () => {
    expect(publishChecklist(ready, view(ready), opts)).toEqual([]);
    expect(view(ready).canPublish).toBe(true);
  });
});

describe("TikTok before Vywal's audit", () => {
  it("has no privacy default, and only 'Only me' can be picked", () => {
    expect(EMPTY_TIKTOK_FORM.privacyLevel).toBe("");
    const view = viewTikTokForm(EMPTY_TIKTOK_FORM, creator, "", 10, { privateOnly: true });
    expect(view.privacyOptions.filter((o) => !o.disabled).map((o) => o.value)).toEqual(["SELF_ONLY"]);
    expect(view.privacyOptions.find((o) => o.value === "PUBLIC_TO_EVERYONE")?.reason).toBe(PRIVATE_ONLY_REASON);
  });
  it("refuses a public choice made before the flag applied", () => {
    const v = { ...EMPTY_TIKTOK_FORM, privacyLevel: "PUBLIC_TO_EVERYONE", userConsented: true };
    const view = viewTikTokForm(v, creator, "", 10, { privateOnly: true });
    expect(view.canPublish).toBe(false);
    expect(view.errors).toContain("Choose who can see this video again.");
  });
  it("offers every option once audited", () => {
    const view = viewTikTokForm(EMPTY_TIKTOK_FORM, creator, "", 10);
    expect(view.privacyOptions.every((o) => !o.disabled)).toBe(true);
  });
});
