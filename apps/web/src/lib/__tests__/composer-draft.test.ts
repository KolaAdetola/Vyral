import { describe, expect, it } from "vitest";
import { EMPTY_TEXT } from "../composer-form";
import { draftKey, isEmptyDraft, parseDraft, serializeDraft, type ComposerDraft } from "../composer-draft";
import { EMPTY_TIKTOK_FORM } from "../tiktok-form";

const known = { videoIds: new Set(["v1"]), accountIds: new Set(["yt1", "tt1"]), youtubePrivateOnly: false };
const draft = (over: Partial<ComposerDraft> = {}): ComposerDraft => ({
  videoId: "v1",
  text: { ...EMPTY_TEXT, title: "Puff-puff 3 ways", caption: "Sweet, spicy, savoury." },
  selected: ["yt1", "tt1"],
  ytPrivacy: "public",
  ytKids: false,
  ytTags: "jollof, street food",
  ytCategory: "26",
  tiktok: { accountId: "tt1", values: { ...EMPTY_TIKTOK_FORM, privacyLevel: "SELF_ONLY", allowComment: true, userConsented: true } },
  ...over,
});

describe("composer draft", () => {
  it("restores what was typed and picked", () => {
    const back = parseDraft(serializeDraft(draft()), known)!;
    expect(back.videoId).toBe("v1");
    expect(back.text.title).toBe("Puff-puff 3 ways");
    expect(back.selected).toEqual(["yt1", "tt1"]);
    expect(back.ytTags).toBe("jollof, street food");
    expect(back.ytCategory).toBe("26");
    expect(back.tiktok.values.privacyLevel).toBe("SELF_ONLY");
    expect(back.tiktok.values.allowComment).toBe(true);
  });

  it("never restores TikTok consent: it's asked again above Publish", () => {
    const stored = serializeDraft(draft());
    expect(stored).not.toContain("userConsented");
    expect(parseDraft(stored, known)!.tiktok.values.userConsented).toBe(false);
  });

  it("drops a video or account that's gone, and the TikTok settings with its account", () => {
    const back = parseDraft(serializeDraft(draft({ videoId: "gone", selected: ["yt1", "tt-gone"], tiktok: { accountId: "tt-gone", values: EMPTY_TIKTOK_FORM } })), known)!;
    expect(back.videoId).toBe("");
    expect(back.selected).toEqual(["yt1"]);
    expect(back.tiktok).toEqual({ accountId: null, values: EMPTY_TIKTOK_FORM });
  });

  it("turns a stored public visibility private while Vywal is unaudited", () => {
    expect(parseDraft(serializeDraft(draft()), { ...known, youtubePrivateOnly: true })!.ytPrivacy).toBe("private");
  });

  it("starts fresh on anything malformed, and keeps no unknown fields such as tokens", () => {
    expect(parseDraft(null, known)).toBeNull();
    expect(parseDraft("not json", known)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 2 }), known)).toBeNull();
    const withToken = JSON.stringify({ ...JSON.parse(serializeDraft(draft())), accessToken: "ya29.secret" });
    expect(JSON.stringify(parseDraft(withToken, known))).not.toContain("ya29");
  });

  it("knows an untouched form is empty, and keys drafts per workspace and user", () => {
    const blank: ComposerDraft = { ...draft(), videoId: "", text: EMPTY_TEXT, selected: [], ytKids: null, ytTags: "", ytCategory: "" };
    expect(isEmptyDraft(blank)).toBe(true);
    expect(isEmptyDraft(draft())).toBe(false);
    expect(draftKey("ws1", "u1")).not.toBe(draftKey("ws2", "u1"));
    expect(draftKey("ws1", "u1")).not.toBe(draftKey("ws1", "u2"));
  });
});
