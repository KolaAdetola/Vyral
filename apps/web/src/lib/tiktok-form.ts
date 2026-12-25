/**
 * The TikTok composer's rules, from TikTok's Content Sharing Guidelines (docs/TIKTOK.md). Pure, so
 * each rule is unit-tested; <TikTokPanel> only renders what this returns. Validity is decided by
 * the SAME tiktokOptionsSchema the server runs (CLAUDE.md rule 7).
 */
import { TEXT_LIMITS, tiktokOptionsSchema, type CreatorInfo } from "@vywal/shared";

export const TIKTOK_CAPTION_LIMIT = TEXT_LIMITS.TIKTOK.caption;

export const MUSIC_USAGE_URL = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
export const BRANDED_CONTENT_POLICY_URL = "https://www.tiktok.com/legal/page/global/bc-policy/en";

export const PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

/** The form's state. Everything starts empty or off: nothing is pre-chosen for the user. */
export interface TikTokFormValues {
  privacyLevel: string;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  commercialContent: boolean;
  yourBrand: boolean;
  brandedContent: boolean;
  userConsented: boolean;
}

export const EMPTY_TIKTOK_FORM: TikTokFormValues = {
  privacyLevel: "", // NO default (TikTok rule)
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
  commercialContent: false,
  yourBrand: false,
  brandedContent: false,
  userConsented: false,
};

export const BRANDED_PRIVATE_REASON = "Branded content visibility can't be set to private.";
/** Until TikTok audits Vywal, it only accepts private posts (docs/TIKTOK.md). */
export const PRIVATE_ONLY_REASON = "Other options unlock after TikTok's review of Vywal.";

/** Apply one change, keeping the form consistent the way TikTok's rules require. */
export function updateTikTokForm(values: TikTokFormValues, patch: Partial<TikTokFormValues>): TikTokFormValues {
  const next = { ...values, ...patch };
  // Turning disclosure off clears both choices.
  if (!next.commercialContent) {
    next.yourBrand = false;
    next.brandedContent = false;
  }
  // Branded content can't be private: if "Only me" was chosen, clear it so the user picks again.
  if (next.brandedContent && next.privacyLevel === "SELF_ONLY") next.privacyLevel = "";
  return next;
}

export interface TikTokFormView {
  privacyOptions: { value: string; label: string; disabled: boolean; reason?: string }[];
  interactions: { key: "allowComment" | "allowDuet" | "allowStitch"; label: string; disabled: boolean }[];
  /** Under the disclosure toggle. */
  disclosureHint: string;
  /** "Your video will be labeled as ..." once a choice is made. */
  declaration: string | null;
  needsDisclosureChoice: boolean;
  /** Directly above the Publish button. */
  consent: { text: string; links: { label: string; href: string }[] };
  captionCount: string;
  captionTooLong: boolean;
  tooLong: boolean;
  errors: string[];
  canPublish: boolean;
}

export function viewTikTokForm(
  values: TikTokFormValues,
  creator: CreatorInfo,
  caption: string,
  videoDurationSec: number | null,
  /** TIKTOK_AUDIT_PASSED isn't "true": only "Only me" can be picked. */
  opts: { privateOnly?: boolean } = {},
): TikTokFormView {
  const privacyOptions = creator.privacyLevelOptions.map((value) => {
    const branded = value === "SELF_ONLY" && values.brandedContent;
    const unaudited = !!opts.privateOnly && value !== "SELF_ONLY";
    return {
      value,
      label: PRIVACY_LABELS[value] ?? value,
      disabled: branded || unaudited,
      reason: branded ? BRANDED_PRIVATE_REASON : unaudited ? PRIVATE_ONLY_REASON : undefined,
    };
  });

  const interactions = [
    { key: "allowComment" as const, label: "Allow comments", disabled: creator.commentDisabled },
    { key: "allowDuet" as const, label: "Allow Duet", disabled: creator.duetDisabled },
    { key: "allowStitch" as const, label: "Allow Stitch", disabled: creator.stitchDisabled },
  ];

  const needsDisclosureChoice = values.commercialContent && !values.yourBrand && !values.brandedContent;
  const declaration = !values.commercialContent
    ? null
    : values.brandedContent
      ? "Your video will be labeled as \"Paid partnership\". This can't be changed once your video is posted."
      : values.yourBrand
        ? "Your video will be labeled as \"Promotional content\". This can't be changed once your video is posted."
        : null;

  const consent = values.brandedContent
    ? {
        text: "By posting, you agree to TikTok's Branded Content Policy and Music Usage Confirmation.",
        links: [
          { label: "Branded Content Policy", href: BRANDED_CONTENT_POLICY_URL },
          { label: "Music Usage Confirmation", href: MUSIC_USAGE_URL },
        ],
      }
    : {
        text: "By posting, you agree to TikTok's Music Usage Confirmation.",
        links: [{ label: "Music Usage Confirmation", href: MUSIC_USAGE_URL }],
      };

  const captionTooLong = caption.length > TIKTOK_CAPTION_LIMIT;
  const tooLong = creator.maxVideoDurationSec > 0 && (videoDurationSec ?? 0) > creator.maxVideoDurationSec;

  const errors: string[] = [];
  if (!creator.canPostNow) errors.push("This TikTok account can't post right now. Try again later.");
  if (tooLong) errors.push(`This account can post videos up to ${creator.maxVideoDurationSec} seconds.`);
  if (captionTooLong) errors.push(`Captions can be up to ${TIKTOK_CAPTION_LIMIT} characters.`);
  if (values.privacyLevel && !creator.privacyLevelOptions.includes(values.privacyLevel)) {
    errors.push("Choose who can see this video again.");
  } else if (values.privacyLevel && privacyOptions.find((o) => o.value === values.privacyLevel)?.disabled) {
    errors.push("Choose who can see this video again.");
  }

  const schemaOk = tiktokOptionsSchema.safeParse(values).success;
  return {
    privacyOptions,
    interactions,
    disclosureHint: needsDisclosureChoice
      ? "You need to indicate if your content promotes yourself, a third party, or both."
      : "Turn on to disclose that this video promotes goods or services in exchange for something of value. Your video could promote yourself, a third party, or both.",
    declaration,
    needsDisclosureChoice,
    consent,
    captionCount: `${caption.length}/${TIKTOK_CAPTION_LIMIT}`,
    captionTooLong,
    tooLong,
    errors,
    canPublish: schemaOk && errors.length === 0 && videoDurationSec !== null,
  };
}

/**
 * What the TikTok settings still need, in on-screen order. The caption length is left out: the
 * composer checks every platform's caption in one place (lib/composer-form.ts).
 */
export function tiktokSettingsChecklist(values: TikTokFormValues, view: TikTokFormView): string[] {
  const items = view.errors.filter((e) => !(view.captionTooLong && e.startsWith("Captions can be up to")));
  if (!values.privacyLevel) items.push("Choose who can view this video.");
  if (view.needsDisclosureChoice) items.push("Choose Your brand, Branded content, or both.");
  if (!values.userConsented) items.push("Agree to TikTok's terms above the Publish button.");
  return items;
}

/**
 * Everything still standing between the user and Publish on a TikTok-only post, in the order they
 * appear on screen (the design's "Open issues" list). Empty exactly when Publish can be pressed.
 */
export function publishChecklist(
  values: TikTokFormValues,
  view: TikTokFormView | null,
  opts: { hasVideo: boolean; hasAccount: boolean },
): string[] {
  const items: string[] = [];
  if (!opts.hasVideo) items.push("Choose or upload a video.");
  if (!opts.hasAccount) items.push("Pick a TikTok account.");
  if (!view) return items;
  if (view.captionTooLong) items.push(`Captions can be up to ${TIKTOK_CAPTION_LIMIT} characters.`);
  items.push(...tiktokSettingsChecklist(values, view));
  return items;
}
