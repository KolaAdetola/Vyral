import { describe, expect, it } from "vitest";
import {
  HASHTAGS_MAX,
  addHashtags,
  appendHashtags,
  countHashtagsInText,
  createHashtagSetSchema,
  normalizeHashtag,
  parseHashtags,
  recentHashtagsSchema,
  withHiddenTags,
} from "../hashtags";

describe("parsing hashtags", () => {
  it("splits pasted text on spaces, commas and #", () => {
    expect(parseHashtags("#a #b, c")).toEqual(["a", "b", "c"]);
    expect(parseHashtags("#jollof#lagos")).toEqual(["jollof", "lagos"]);
    expect(parseHashtags("  ,, # ")).toEqual([]);
  });

  it("strips punctuation, spaces and emoji, keeping letters, numbers and underscore in any script", () => {
    expect(normalizeHashtag("#Lagos!")).toBe("Lagos");
    expect(normalizeHashtag("street-food")).toBe("streetfood");
    expect(normalizeHashtag("fire🔥️")).toBe("fire");
    expect(normalizeHashtag("1️⃣")).toBe("1");
    expect(normalizeHashtag("naija_vibes2026")).toBe("naija_vibes2026");
    expect(normalizeHashtag("Àbẹ́òkúta")).toBe("Àbẹ́òkúta");
    expect(normalizeHashtag("🔥🔥")).toBe("");
  });

  it("cuts a tag to 100 characters", () => {
    expect(normalizeHashtag("a".repeat(150))).toHaveLength(100);
  });

  it("drops duplicates in any case, keeping the first spelling", () => {
    expect(parseHashtags("#Lagos #lagos LAGOS #Abuja")).toEqual(["Lagos", "Abuja"]);
    const r = addHashtags(["Lagos"], ["lagos", "abuja"]);
    expect(r.tags).toEqual(["Lagos", "abuja"]);
    expect(r.added).toEqual(["abuja"]);
    expect(r.duplicates).toBe(1);
  });

  it("stops at the maximum and says how many didn't fit", () => {
    const many = Array.from({ length: HASHTAGS_MAX }, (_, i) => `t${i}`);
    const r = addHashtags(many, ["extra", "more"]);
    expect(r.tags).toHaveLength(HASHTAGS_MAX);
    expect(r.overLimit).toBe(2);
  });
});

describe("adding hashtags to a caption", () => {
  it("adds them at the end after a blank line", () => {
    expect(appendHashtags("Puff-puff three ways.", ["food", "lagos"])).toBe("Puff-puff three ways.\n\n#food #lagos");
    expect(appendHashtags("", ["food"])).toBe("#food");
  });

  it("never repeats a hashtag already written in the caption", () => {
    expect(appendHashtags("Best #Food in town", ["food", "lagos"])).toBe("Best #Food in town\n\n#lagos");
    expect(appendHashtags("All here #a #b", ["a", "B"])).toBe("All here #a #b");
  });

  it("counts every hashtag in the final text", () => {
    expect(countHashtagsInText(appendHashtags("Hi #one", ["two", "three"]))).toBe(3);
  });

  it("copies the words into hidden tags only while they fit in 500 characters", () => {
    expect(withHiddenTags(["cooking"], ["Cooking", "lagos"]).tags).toEqual(["cooking", "lagos"]);
    const long = "x".repeat(99);
    const own = [long, long, long, long]; // 396 + 3 commas = 399
    const r = withHiddenTags(own, ["a".repeat(100), "b".repeat(50)]);
    expect(r.tags).toEqual([...own, "a".repeat(100)]);
    expect(r.dropped).toEqual(["b".repeat(50)]);
  });
});

describe("hashtag API input", () => {
  it("accepts a named set of clean, unique tags", () => {
    expect(createHashtagSetSchema.parse({ name: " Campus life ", tags: ["campus", "unilag"] })).toEqual({ name: "Campus life", tags: ["campus", "unilag"] });
  });

  it("rejects tags that aren't cleaned, duplicates, too many, an empty name and extra fields", () => {
    expect(createHashtagSetSchema.safeParse({ name: "x", tags: ["#campus"] }).success).toBe(false);
    expect(createHashtagSetSchema.safeParse({ name: "x", tags: ["a", "A"] }).success).toBe(false);
    expect(createHashtagSetSchema.safeParse({ name: "x", tags: Array.from({ length: 31 }, (_, i) => `t${i}`) }).success).toBe(false);
    expect(createHashtagSetSchema.safeParse({ name: "  ", tags: ["a"] }).success).toBe(false);
    expect(createHashtagSetSchema.safeParse({ name: "x", tags: ["a"], workspaceId: "other" }).success).toBe(false);
    expect(recentHashtagsSchema.safeParse({ tags: [] }).success).toBe(false);
  });
});
