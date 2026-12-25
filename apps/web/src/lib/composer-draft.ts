/**
 * The composer's draft, kept in this browser (localStorage) per workspace and user, so a reload or
 * a closed tab doesn't lose the post. It holds only what the user typed and picked: ids of their
 * own video and accounts, text and settings. Never tokens, never anything from a platform. A draft
 * is never sent anywhere; only Publish sends a post.
 *
 * TikTok consent is never restored: it is asked again each time, right above Publish.
 */
import { z } from "zod";
import { YOUTUBE_CATEGORIES, YOUTUBE_PRIVACY, addHashtags, normalizeHashtag, type YouTubeCategoryId, type YouTubePrivacy } from "@vywal/shared";
import { EMPTY_TEXT, type ComposerText } from "./composer-form";
import { EMPTY_TIKTOK_FORM, type TikTokFormValues } from "./tiktok-form";

export const draftKey = (workspaceId: string, userId: string) => `vywal.composer-draft.v1.${workspaceId}.${userId}`;

export interface ComposerDraft {
  videoId: string;
  text: ComposerText;
  selected: string[];
  ytPrivacy: YouTubePrivacy;
  ytKids: boolean | null;
  ytTags: string;
  ytCategory: YouTubeCategoryId | "";
  /** Hashtag chips, without "#". */
  hashtags: string[];
  /** "Also add as hidden tags". */
  ytHiddenTags: boolean;
  tiktok: { accountId: string | null; values: TikTokFormValues };
}

const str = (max: number) => z.string().max(max);
const draftSchema = z.object({
  v: z.literal(1),
  videoId: str(100),
  text: z.object({
    title: str(500),
    caption: str(10_000),
    youtube: z.object({ on: z.boolean(), title: str(500), caption: str(10_000) }),
    tiktok: z.object({ on: z.boolean(), caption: str(10_000) }),
  }),
  selected: z.array(str(100)).max(20),
  ytPrivacy: z.enum(YOUTUBE_PRIVACY),
  ytKids: z.boolean().nullable(),
  ytTags: str(2000),
  ytCategory: z.union([z.literal(""), z.enum(Object.keys(YOUTUBE_CATEGORIES) as [YouTubeCategoryId, ...YouTubeCategoryId[]])]),
  // Drafts saved before the hashtag helper have neither field.
  hashtags: z.array(str(200)).max(100).default([]),
  ytHiddenTags: z.boolean().default(false),
  tiktok: z.object({
    accountId: str(100).nullable(),
    values: z.object({
      privacyLevel: str(50),
      allowComment: z.boolean(),
      allowDuet: z.boolean(),
      allowStitch: z.boolean(),
      commercialContent: z.boolean(),
      yourBrand: z.boolean(),
      brandedContent: z.boolean(),
    }),
  }),
});

/** True when there's nothing worth keeping (a fresh form). */
export function isEmptyDraft(d: ComposerDraft): boolean {
  const t = d.text;
  return (
    !d.videoId &&
    d.selected.length === 0 &&
    !t.title &&
    !t.caption &&
    !t.youtube.on &&
    !t.tiktok.on &&
    !d.ytTags &&
    !d.ytCategory &&
    d.hashtags.length === 0 &&
    d.ytKids === null
  );
}

export function serializeDraft(d: ComposerDraft): string {
  // Consent is left out on purpose (see the file comment).
  const { userConsented: _consent, ...values } = d.tiktok.values;
  void _consent;
  return JSON.stringify({ v: 1, ...d, tiktok: { accountId: d.tiktok.accountId, values } });
}

/**
 * A stored draft, checked and cleaned for this workspace: a video or account that no longer exists
 * here is dropped, a public visibility is turned private while Vywal is unaudited, and TikTok
 * consent starts unticked. Anything malformed gives null (start fresh).
 */
export function parseDraft(
  raw: string | null,
  known: { videoIds: ReadonlySet<string>; accountIds: ReadonlySet<string>; youtubePrivateOnly: boolean },
): ComposerDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = draftSchema.safeParse(data);
  if (!r.success) return null;
  const d = r.data;
  const selected = d.selected.filter((id) => known.accountIds.has(id));
  const ttAccount = d.tiktok.accountId && selected.includes(d.tiktok.accountId) ? d.tiktok.accountId : null;
  return {
    videoId: known.videoIds.has(d.videoId) ? d.videoId : "",
    text: { ...EMPTY_TEXT, ...d.text },
    selected,
    ytPrivacy: known.youtubePrivateOnly ? "private" : d.ytPrivacy,
    ytKids: d.ytKids,
    ytTags: d.ytTags,
    ytCategory: d.ytCategory,
    // Cleaned again, in case the stored copy was edited: same rules as typing them.
    hashtags: addHashtags([], d.hashtags.map(normalizeHashtag).filter(Boolean)).tags,
    ytHiddenTags: d.ytHiddenTags,
    tiktok: ttAccount
      ? { accountId: ttAccount, values: { ...EMPTY_TIKTOK_FORM, ...d.tiktok.values, userConsented: false } }
      : { accountId: null, values: EMPTY_TIKTOK_FORM },
  };
}
