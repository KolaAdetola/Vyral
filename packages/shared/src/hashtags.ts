/**
 * Hashtag rules for the composer's hashtag helper, shared by the browser and the API (rule 7).
 *
 * A hashtag is stored without its "#": letters, numbers and underscore only, in any script. Tags are
 * added only when the user types, pastes or clicks one; nothing here adds a tag on its own, and
 * nothing here fetches or suggests tags.
 */
import { z } from "zod";
import { YOUTUBE_TAGS_MAX_CHARS, youtubeTagsLength } from "./schemas";

export const HASHTAG_MAX_CHARS = 100;
/** Tags on one post, and in one saved set. */
export const HASHTAGS_MAX = 30;
export const HASHTAG_SETS_MAX = 20;
export const HASHTAG_SET_NAME_MAX = 40;
export const RECENT_HASHTAGS_MAX = 10;
/** YouTube ignores every hashtag on a video that has more than this many. */
export const YOUTUBE_HASHTAGS_MAX = 15;
export const HASHTAG_HELP = "Hashtags help people find your video. Add the ones that fit.";

// Letters (with their combining marks), numbers and underscore. Emoji are none of these, but the
// emoji variation selectors and the keycap mark are marks, so they are dropped separately.
const NOT_ALLOWED = /[^\p{L}\p{M}\p{N}_]/gu;
const EMOJI_MARKS = /[\uFE00-\uFE0F\u20E3]/gu;
const IN_TEXT = /#([\p{L}\p{M}\p{N}_]+)/gu;

/** One tag as typed ("#Lagos!", "street food") cleaned to what is stored ("Lagos", "streetfood"); "" if nothing is left. */
export function normalizeHashtag(raw: string): string {
  return raw.replace(NOT_ALLOWED, "").replace(EMOJI_MARKS, "").slice(0, HASHTAG_MAX_CHARS);
}

const key = (tag: string) => tag.toLowerCase();

/** Every tag in pasted or typed text: "#a #b, c" and "#a#b" both give ["a", "b", ...]. Duplicates dropped, first spelling kept. */
export function parseHashtags(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[\s,#]+/u)) {
    const tag = normalizeHashtag(part);
    if (tag && !seen.has(key(tag))) {
      seen.add(key(tag));
      out.push(tag);
    }
  }
  return out;
}

/** `existing` plus the new tags, in order, without duplicates (any case) and at most `max`. */
export function addHashtags(existing: readonly string[], incoming: readonly string[], max = HASHTAGS_MAX) {
  const tags = [...existing];
  const seen = new Set(existing.map(key));
  const added: string[] = [];
  let duplicates = 0;
  let overLimit = 0;
  for (const tag of incoming) {
    if (seen.has(key(tag))) duplicates++;
    else if (tags.length >= max) overLimit++;
    else {
      seen.add(key(tag));
      tags.push(tag);
      added.push(tag);
    }
  }
  return { tags, added, duplicates, overLimit };
}

/** The hashtags already written in a caption, lower-cased. */
export function hashtagsInText(text: string): Set<string> {
  return new Set([...text.matchAll(IN_TEXT)].map((m) => key(m[1])));
}

export const countHashtagsInText = (text: string) => [...text.matchAll(IN_TEXT)].length;

/**
 * The text with the tags added at the end as "#a #b", skipping any already written in it.
 * A blank line separates them from the text; unchanged when there is nothing to add.
 */
export function appendHashtags(text: string, tags: readonly string[]): string {
  const present = hashtagsInText(text);
  const extra = tags.filter((t) => !present.has(key(t)));
  if (!extra.length) return text;
  const line = extra.map((t) => `#${t}`).join(" ");
  const body = text.trimEnd();
  return body ? `${body}\n\n${line}` : line;
}

/**
 * The words of the hashtags added to YouTube's hidden tags, after the user's own tags, while the
 * total stays within YouTube's 500 characters. `dropped` are the words that didn't fit.
 */
export function withHiddenTags(ownTags: readonly string[], hashtags: readonly string[]) {
  const tags = [...ownTags];
  const seen = new Set(ownTags.map(key));
  const dropped: string[] = [];
  for (const word of hashtags) {
    if (seen.has(key(word))) continue;
    if (youtubeTagsLength([...tags, word]) > YOUTUBE_TAGS_MAX_CHARS) dropped.push(word);
    else {
      seen.add(key(word));
      tags.push(word);
    }
  }
  return { tags, dropped };
}

/** A stored tag: already cleaned, so the API rejects anything normalizeHashtag would change. */
export const hashtagSchema = z
  .string()
  .min(1, "A hashtag can't be empty")
  .max(HASHTAG_MAX_CHARS, `A hashtag can be at most ${HASHTAG_MAX_CHARS} characters`)
  .refine((t) => normalizeHashtag(t) === t, "Hashtags can only have letters, numbers and underscores");

const uniqueTags = (tags: string[]) => new Set(tags.map(key)).size === tags.length;

export const hashtagListSchema = z
  .array(hashtagSchema)
  .min(1, "Add at least one hashtag")
  .max(HASHTAGS_MAX, `Up to ${HASHTAGS_MAX} hashtags`)
  .refine(uniqueTags, "Each hashtag can only be in the list once");

export const hashtagSetNameSchema = z
  .string()
  .trim()
  .min(1, "Give the set a name")
  .max(HASHTAG_SET_NAME_MAX, `A set name can be at most ${HASHTAG_SET_NAME_MAX} characters`);

export const createHashtagSetSchema = z.object({ name: hashtagSetNameSchema, tags: hashtagListSchema }).strict();
export const renameHashtagSetSchema = z.object({ name: hashtagSetNameSchema }).strict();
export const recentHashtagsSchema = z.object({ tags: hashtagListSchema }).strict();
