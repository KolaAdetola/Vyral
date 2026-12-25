import { describe, expect, it } from "vitest";
import {
  EMPTY_TEXT,
  buildPostBody,
  composerChecklist,
  composerIssues,
  countHashtags,
  counter,
  customize,
  effectiveText,
  finalText,
  hashtagCounter,
  missingHint,
  parseTags,
  platformSummary,
  removeShorts,
  schemaProblem,
  strictLimit,
  summaryLine,
  titleFromVideoName,
  visibleIssues,
  type ComposerPlatform,
  type ComposerText,
} from "../composer-form";
import { EMPTY_TIKTOK_FORM } from "../tiktok-form";

const YT = new Set<ComposerPlatform>(["YOUTUBE"]);
const TT = new Set<ComposerPlatform>(["TIKTOK"]);
const BOTH = new Set<ComposerPlatform>(["YOUTUBE", "TIKTOK"]);
const text = (over: Partial<ComposerText> = {}): ComposerText => ({ ...EMPTY_TEXT, title: "Puff-puff 3 ways", caption: "Sweet, spicy, savoury.", ...over });
const issues = (
  t: ComposerText,
  platforms = BOTH,
  extra: { hasVideo?: boolean; videoName?: string; kids?: boolean | null } = {},
) =>
  composerIssues({
    text: t,
    platforms,
    hasVideo: extra.hasVideo ?? true,
    videoName: extra.videoName,
    youtubeMadeForKids: extra.kids === undefined ? false : extra.kids,
  });
const texts = (list: { text: string }[]) => list.map((i) => i.text);

describe("composer text", () => {
  it("uses the shared text unless a platform is customized, and customizing starts from the shared text", () => {
    const t = customize(text(), "YOUTUBE", true);
    expect(t.youtube).toEqual({ on: true, title: "Puff-puff 3 ways", caption: "Sweet, spicy, savoury." });
    const edited = { ...t, youtube: { ...t.youtube, title: "Own title" }, caption: "Shared changed" };
    expect(effectiveText(edited)).toEqual({ ytTitle: "Own title", ytCaption: "Sweet, spicy, savoury.", ttCaption: "Shared changed" });
    expect(effectiveText(customize(edited, "YOUTUBE", false)).ytTitle).toBe("Puff-puff 3 ways");
  });

  it("counts toward the limit, warning in the last 10%", () => {
    expect(counter(10, 100)).toEqual({ text: "10 / 100", extra: "", state: "ok" });
    expect(counter(95, 100)).toEqual({ text: "95 / 100", extra: "5 left", state: "near" });
    expect(counter(2300, 2200)).toEqual({ text: "2,300 / 2,200", extra: "100 over", state: "over" });
    expect(strictLimit(BOTH)).toEqual({ name: "TikTok", max: 2200 });
    expect(strictLimit(YT)).toEqual({ name: "YouTube", max: 5000 });
    expect(strictLimit(new Set())).toBeNull();
  });

  it("hashtag helpers", () => {
    expect(countHashtags("#a #b_c #ñandú no#tag? x # y")).toBe(4);
    expect(removeShorts("Great clip #Shorts #food")).toBe("Great clip #food");
    expect(removeShorts("#shortsfeed stays")).toBe("#shortsfeed stays");
    expect(titleFromVideoName("puff-puff.MP4")).toBe("puff-puff");
  });
});

describe("composer issues (design copy)", () => {
  it("a clean post has none", () => {
    expect(issues(text())).toEqual([]);
  });

  it("YouTube needs a made-for-kids answer: no default, and either answer is fine", () => {
    expect(issues(text(), YT, { kids: null })).toEqual([
      {
        level: "err",
        field: "YOUTUBE",
        platform: "YOUTUBE",
        text: "Say whether this video is made for kids. YouTube requires an answer.",
      },
    ]);
    expect(issues(text(), YT, { kids: true })).toEqual([]);
    expect(issues(text(), TT, { kids: null })).toEqual([]);
  });

  it("needs a video and an account", () => {
    expect(texts(issues(text(), new Set(), { hasVideo: false }))).toEqual([
      "No video selected. Choose one from your library or upload one.",
      "No account selected. Pick at least one account to post to.",
    ]);
  });

  it("YouTube needs a title, offering the video name when there is one", () => {
    const [i] = issues(text({ title: " " }), YT, { videoName: "clip.mp4" });
    expect(i).toMatchObject({ level: "err", field: "title", platform: "YOUTUBE", fix: "useVideoName" });
    // TikTok alone doesn't need one.
    expect(issues(text({ title: "" }), TT)).toEqual([]);
    // Customized: the issue moves to the YouTube tab, with no shared-title fix.
    const custom = customize(text(), "YOUTUBE", true);
    const [c] = issues({ ...custom, youtube: { ...custom.youtube, title: "" } }, YT, { videoName: "clip.mp4" });
    expect(c).toMatchObject({ field: "YOUTUBE" });
    expect(c!.fix).toBeUndefined();
  });

  it("over-limit title and captions are errors", () => {
    expect(texts(issues(text({ title: "x".repeat(103) }), YT))).toEqual(["The title is 3 characters over YouTube's limit of 100. Shorten it."]);
    const long = "x".repeat(2300);
    const [tt] = issues(text({ caption: long }), BOTH);
    expect(tt).toMatchObject({
      field: "caption",
      platform: "TIKTOK",
      fix: "customizeTikTok",
      text: "This caption is 100 characters over TikTok's limit of 2,200. Shorten it, or write a shorter one just for TikTok.",
    });
    expect(texts(issues(text({ caption: "x".repeat(5001) }), YT))).toEqual(["This caption is 1 character over YouTube's limit of 5,000. Shorten it."]);
  });

  it("refuses < and > for YouTube only", () => {
    expect(issues(text({ caption: "a <b>" }), YT)[0]).toMatchObject({ level: "err", field: "caption" });
    expect(issues(text({ caption: "a <b>" }), TT)).toEqual([]);
  });

  it("warns about more than 15 hashtags on YouTube and #Shorts on TikTok", () => {
    const tags = Array.from({ length: 16 }, (_, i) => `#t${i}`).join(" ");
    expect(issues(text({ caption: tags }), YT)[0]).toMatchObject({ level: "warn", text: "YouTube ignores every hashtag when there are more than 15. You have 16." });
    const shorts = issues(text({ caption: "Clip #Shorts" }), BOTH);
    expect(shorts).toEqual([expect.objectContaining({ level: "warn", platform: "TIKTOK", fix: "customizeTikTok" })]);
    const custom = customize(text({ caption: "Clip #Shorts" }), "TIKTOK", true);
    expect(issues(custom, TT)[0]).toMatchObject({ field: "TIKTOK", fix: "removeShorts" });
  });

  it("warns when the TikTok caption is empty", () => {
    expect(issues(text({ caption: "" }), TT)[0]).toMatchObject({ level: "warn", platform: "TIKTOK" });
  });
});

describe("the publish request", () => {
  const tiktok = { ...EMPTY_TIKTOK_FORM, privacyLevel: "SELF_ONLY", userConsented: true };
  const accounts = [
    { id: "yt1", platform: "YOUTUBE" as const },
    { id: "tt1", platform: "TIKTOK" as const },
  ];
  const build = (t: ComposerText, kids: boolean | null = false) =>
    buildPostBody({
      requestId: "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b",
      videoId: "v1",
      text: t,
      accounts,
      youtubePrivacy: "unlisted",
      youtubeMadeForKids: kids,
      tiktok,
    });

  it("sends overrides only for customized platforms, and passes the server's schema", () => {
    const shared = build(text());
    expect(shared.sharedTitle).toBe("Puff-puff 3 ways");
    expect(shared.targets).toEqual([
      { socialAccountId: "yt1", platform: "YOUTUBE", platformOptions: { privacyStatus: "unlisted", madeForKids: false } },
      { socialAccountId: "tt1", platform: "TIKTOK", platformOptions: tiktok },
    ]);
    expect(schemaProblem(shared)).toBeNull();

    const custom = customize(text(), "TIKTOK", true);
    const body = build({ ...custom, tiktok: { on: true, caption: "Short for TikTok" } });
    expect(body.targets[1]).toMatchObject({ captionOverride: "Short for TikTok" });
    expect(body.targets[0]).not.toHaveProperty("captionOverride");
  });

  it("the schema catches what the server would refuse", () => {
    expect(schemaProblem(build(text({ title: "" })))).toBe("YouTube needs a title");
    expect(build(text({ title: "  " })).sharedTitle).toBeUndefined();
    const unanswered = build(text(), null);
    expect(unanswered.targets[0]!.platformOptions).not.toHaveProperty("madeForKids");
    expect(schemaProblem(unanswered)).toBe("Say whether this video is made for kids. YouTube requires an answer.");
  });
});

describe("calm validation", () => {
  const empty = () =>
    composerIssues({ text: EMPTY_TEXT, platforms: new Set(), hasVideo: false, youtubeMadeForKids: null });
  const checklist = (over: Partial<Parameters<typeof composerChecklist>[0]> = {}) =>
    composerChecklist({ hasVideo: false, platforms: new Set(), ytTitle: "", youtubeMadeForKids: null, tiktok: null, ...over });

  it("shows no errors on first load, even though the empty form has some", () => {
    expect(empty().some((i) => i.level === "err")).toBe(true);
    expect(visibleIssues(empty(), { attempted: false, touched: new Set() })).toEqual([]);
  });

  it("shows a field's errors once the user leaves it, and every error after a Publish attempt", () => {
    const yt = composerIssues({ text: EMPTY_TEXT, platforms: YT, hasVideo: false, youtubeMadeForKids: null });
    expect(texts(visibleIssues(yt, { attempted: false, touched: new Set(["title"]) }))).toEqual([
      "YouTube needs a title. Add a short one that says what the video is about.",
    ]);
    const all = visibleIssues(yt, { attempted: true, touched: new Set() });
    expect(all.map((i) => i.field)).toEqual(["video", "title", "YOUTUBE"]);
  });

  it("shows each error once", () => {
    const twice = [...empty(), ...empty()];
    expect(visibleIssues(twice, { attempted: true, touched: new Set() })).toHaveLength(empty().length);
  });

  it("checklist starts with video and account, then each platform's required steps, all neutral", () => {
    expect(checklist().map((i) => [i.label, i.done])).toEqual([
      ["Video chosen", false],
      ["Account chosen", false],
    ]);
    const both = checklist({
      hasVideo: true,
      platforms: BOTH,
      ytTitle: "Hi",
      youtubeMadeForKids: false,
      tiktok: { loaded: true, privacyChosen: false, needsDisclosureChoice: false, consented: false },
    });
    expect(both.filter((i) => !i.done).map((i) => i.key)).toEqual(["tt-privacy", "tt-consent"]);
  });

  it("Publish stays disabled until every checklist step is done", () => {
    const ready = (c: ReturnType<typeof checklist>) => c.every((i) => i.done);
    expect(ready(checklist())).toBe(false);
    expect(ready(checklist({ hasVideo: true, platforms: YT, ytTitle: "Hi" }))).toBe(false); // kids unanswered
    expect(ready(checklist({ hasVideo: true, platforms: YT, ytTitle: "Hi", youtubeMadeForKids: true }))).toBe(true);
  });

  it("names what's missing under Publish", () => {
    expect(missingHint(checklist())).toBe("Choose a video and pick an account.");
    expect(missingHint(checklist({ hasVideo: true, platforms: YT }))).toBe(
      "Add a YouTube title and answer YouTube's made-for-kids question.",
    );
    const many = checklist({ platforms: BOTH, tiktok: { loaded: true, privacyChosen: false, needsDisclosureChoice: false, consented: false } });
    expect(missingHint(many)).toBe("Choose a video, add a YouTube title and 3 more things.");
    expect(missingHint(checklist({ hasVideo: true, platforms: YT, ytTitle: "Hi", youtubeMadeForKids: true }))).toBeNull();
    expect(missingHint(checklist({ hasVideo: true, platforms: YT, ytTitle: "Hi", youtubeMadeForKids: true }), 1)).toBe(
      "Fix the problem in the form to publish.",
    );
  });
});

describe("YouTube tags, category and the platform cards", () => {
  it("parses comma-separated tags: trims, drops #, blanks and repeats", () => {
    expect(parseTags(" #jollof, street  food,, Jollof ,<b>lagos</b>")).toEqual(["jollof", "street food", "blagos/b"]);
    expect(parseTags("")).toEqual([]);
  });

  it("flags tags over YouTube's 500 characters", () => {
    const long = Array.from({ length: 60 }, (_, i) => `tag${String(i).padStart(6, "0")}`);
    const list = composerIssues({ text: text(), platforms: YT, hasVideo: true, youtubeMadeForKids: false, youtubeTags: long });
    expect(list.some((i) => i.level === "err" && i.text.startsWith("Tags are"))).toBe(true);
  });

  it("sends tags and category only when set", () => {
    const base = {
      requestId: "7d0c2f1e-1b2a-4c3d-9e8f-0a1b2c3d4e5f",
      videoId: "v1",
      text: text(),
      accounts: [{ id: "yt1", platform: "YOUTUBE" as const }],
      youtubePrivacy: "private" as const,
      youtubeMadeForKids: false,
      tiktok: EMPTY_TIKTOK_FORM,
    };
    expect(buildPostBody(base).targets[0]!.platformOptions).toEqual({ privacyStatus: "private", madeForKids: false });
    const tagged = buildPostBody({ ...base, youtubeTags: ["jollof"], youtubeCategory: "26" });
    expect(tagged.targets[0]!.platformOptions).toEqual({ privacyStatus: "private", madeForKids: false, tags: ["jollof"], categoryId: "26" });
    expect(schemaProblem(tagged)).toBeNull();
  });

  it("summarises each card in one muted line", () => {
    const input = { ytTitle: "", youtubeMadeForKids: null, youtubeVisibility: "Private", tiktokVisibility: null, tiktokLoaded: true };
    expect(platformSummary("YOUTUBE", input)).toEqual({ text: "Title not added", needsAttention: true });
    expect(platformSummary("YOUTUBE", { ...input, ytTitle: "Hi" }).text).toBe("Made for kids not answered");
    expect(platformSummary("YOUTUBE", { ...input, ytTitle: "Hi", youtubeMadeForKids: false })).toEqual({ text: "Private, post now", needsAttention: false });
    expect(platformSummary("TIKTOK", input)).toEqual({ text: "Visibility not chosen", needsAttention: true });
    expect(platformSummary("TIKTOK", { ...input, tiktokVisibility: "Only me" }).text).toBe("Only me, post now");
    expect(platformSummary("TIKTOK", { ...input, tiktokLoaded: false }).text).toBe("Loading TikTok settings…");
  });

  it("writes one 'What will happen' line per account", () => {
    expect(summaryLine("Vywal test", "YOUTUBE", "Private")).toBe("Vywal test (YouTube) · Private · now");
    expect(summaryLine("Kupeed", "TIKTOK", "Only me")).toBe("Kupeed (TikTok) · Only me · now");
    expect(summaryLine("Kupeed", "TIKTOK", null)).toBe("Kupeed (TikTok) · Visibility not chosen · now");
  });
});

describe("hashtag chips", () => {
  const accounts = [
    { id: "yt1", platform: "YOUTUBE" as const },
    { id: "tt1", platform: "TIKTOK" as const },
  ];
  const body = (t: ComposerText, hashtags?: string[]) =>
    buildPostBody({
      requestId: "8e1d3a2f-2c3b-4d4e-8f9a-1b2c3d4e5f6a",
      videoId: "v1",
      text: t,
      accounts,
      youtubePrivacy: "private",
      youtubeMadeForKids: false,
      tiktok: { ...EMPTY_TIKTOK_FORM, privacyLevel: "SELF_ONLY", userConsented: true },
      hashtags,
    });
  const chipIssues = (t: ComposerText, hashtags: string[], platforms = BOTH) =>
    composerIssues({ text: t, platforms, hasVideo: true, youtubeMadeForKids: false, hashtags });

  it("adds nothing on its own: without chips the post is exactly what was typed", () => {
    expect(body(text(), [])).toEqual(body(text()));
    expect(body(text()).targets.every((target) => !("captionOverride" in target))).toBe(true);
  });

  it("adds the chips to the end of each platform's caption, and to YouTube's description, not its title", () => {
    const b = body(text(), ["jollof", "lagos"]);
    expect(b.sharedCaption).toBe("Sweet, spicy, savoury.");
    expect(b.sharedTitle).toBe("Puff-puff 3 ways");
    expect(b.targets[0]).toMatchObject({ platform: "YOUTUBE", captionOverride: "Sweet, spicy, savoury.\n\n#jollof #lagos" });
    expect(b.targets[0]).not.toHaveProperty("titleOverride");
    expect(b.targets[1]).toMatchObject({ platform: "TIKTOK", captionOverride: "Sweet, spicy, savoury.\n\n#jollof #lagos" });
    expect(schemaProblem(b)).toBeNull();
  });

  it("adds them to a customized caption too, without repeating a hashtag already in it", () => {
    const t = customize(customize(text(), "TIKTOK", true), "YOUTUBE", true);
    t.tiktok.caption = "Only on TikTok #Lagos";
    t.youtube.caption = "Long YouTube description";
    const f = finalText(t, ["lagos", "jollof"]);
    expect(f.ttCaption).toBe("Only on TikTok #Lagos\n\n#jollof");
    expect(f.ytCaption).toBe("Long YouTube description\n\n#lagos #jollof");
    expect(body(t, ["lagos", "jollof"]).targets[1]).toMatchObject({ captionOverride: "Only on TikTok #Lagos\n\n#jollof" });
  });

  it("blocks a TikTok caption the chips push over 2,200 and says how much to remove", () => {
    const t = text({ caption: "x".repeat(2190) });
    expect(texts(chipIssues(t, [], TT)).some((m) => m.includes("over"))).toBe(false);
    const found = chipIssues(t, ["jollof", "lagos"], TT).find((i) => i.field === "TIKTOK");
    // 2190 + 2 (blank line) + "#jollof #lagos" (14) = 2206
    expect(found).toMatchObject({ level: "err", text: expect.stringContaining("Remove 6 characters") });
  });

  it("blocks more than 15 hashtags on YouTube when chips are involved, and explains why", () => {
    const chips = Array.from({ length: 16 }, (_, i) => `t${i}`);
    expect(chipIssues(text(), chips.slice(0, 15), YT).some((i) => i.field === "YOUTUBE" && i.level === "err")).toBe(false);
    const over = chipIssues(text(), chips, YT).find((i) => i.text.includes("ignores every hashtag"));
    expect(over).toMatchObject({ level: "err", field: "YOUTUBE", text: expect.stringContaining("remove 1") });
    // Hashtags typed in the caption count toward the 15 as well.
    expect(chipIssues(text({ caption: "#a #b" }), chips.slice(0, 14), YT).some((i) => i.text.includes("ignores every hashtag"))).toBe(true);
  });

  it("counts YouTube hashtags out of 15", () => {
    expect(hashtagCounter(12, 15)).toMatchObject({ text: "12 of 15 hashtags", state: "ok" });
    expect(hashtagCounter(15, 15).state).toBe("near");
    expect(hashtagCounter(17, 15)).toMatchObject({ state: "over", extra: "remove 2" });
  });

  it("doesn't apply YouTube's limit to TikTok", () => {
    const chips = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(chipIssues(text(), chips, TT).some((i) => i.text.includes("ignores every hashtag"))).toBe(false);
  });
});
