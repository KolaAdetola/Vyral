import { z } from "zod";
import { PLATFORMS } from "./adapter";
import { TEXT_LIMITS, UPLOAD, VIDEO_LIMITS } from "./limits";
import { isCommonPassword, PASSWORD_MAX, PASSWORD_MIN } from "./passwords";

/** Shared client + server validation. Never trust the client: the API re-runs these. */

export const MADE_FOR_KIDS_REQUIRED = "Say whether this video is made for kids. YouTube requires an answer.";
/**
 * YouTube's "made for kids" declaration (COPPA). It is the creator's own legal statement, so it has
 * NO default and Vywal never answers it for them.
 */
export const madeForKidsSchema = z.boolean({ required_error: MADE_FOR_KIDS_REQUIRED, invalid_type_error: MADE_FOR_KIDS_REQUIRED });

export const videoMetaSchema = z.object({
  mimeType: z.enum(VIDEO_LIMITS.mimeTypes),
  sizeBytes: z.number().int().positive().max(VIDEO_LIMITS.maxSizeBytes),
  durationSec: z.number().positive().max(VIDEO_LIMITS.maxDurationSec),
});
export type VideoMeta = z.infer<typeof videoMetaSchema>;

/** Request for a simple presigned PUT URL (used by the publish spike; the app uses multipart below). */
export const presignUploadSchema = z.object({
  workspaceId: z.string().min(1),
  fileName: z.string().min(1).max(200),
  mimeType: z.enum(VIDEO_LIMITS.mimeTypes),
  sizeBytes: z.number().int().positive().max(VIDEO_LIMITS.maxSizeBytes),
});

/**
 * Resumable multipart upload to R2. Flow: create -> sign each part -> browser PUTs the part and
 * keeps its ETag -> complete (or abort). The API re-checks workspace membership on every call.
 */
export const createMultipartSchema = presignUploadSchema;

export const signPartSchema = z.object({
  workspaceId: z.string().min(1),
  videoId: z.string().min(1),
  uploadId: z.string().min(1),
  partNumber: z.number().int().min(1).max(UPLOAD.maxParts),
});

export const completeMultipartSchema = z.object({
  workspaceId: z.string().min(1),
  videoId: z.string().min(1),
  uploadId: z.string().min(1),
  parts: z
    .array(z.object({ partNumber: z.number().int().min(1).max(UPLOAD.maxParts), etag: z.string().min(1) }))
    .min(1)
    .max(UPLOAD.maxParts),
});

export const abortMultipartSchema = z.object({
  workspaceId: z.string().min(1),
  videoId: z.string().min(1),
  uploadId: z.string().min(1),
});

/**
 * Session-based resumable upload for the app (/api/videos). No workspaceId or uploadId here: the
 * server takes the workspace from the session and keeps the upload id on the Video row.
 * Flow: start -> sign parts in small batches -> browser PUTs 8 MB parts, 3 at a time -> complete.
 * The server lists the stored parts itself on complete, so the client never reports ETags.
 */
export const videoUploadStartSchema = videoMetaSchema.extend({
  fileName: z.string().min(1).max(200),
});
export type VideoUploadStart = z.infer<typeof videoUploadStartSchema>;

export const videoPartsSignSchema = z.object({
  partNumbers: z
    .array(z.number().int().min(1).max(UPLOAD.maxPartsPerVideo))
    .min(1)
    .max(UPLOAD.signBatch)
    .refine((ns) => new Set(ns).size === ns.length, "Each part number can be signed once per request"),
});
export type VideoPartsSign = z.infer<typeof videoPartsSignSchema>;

/** Complete takes no input: the server checks what actually landed in storage. */
export const videoUploadCompleteSchema = z.object({}).strict();

/**
 * Publish spike (PHASES.md step 1). Removed once auth (step 2) and the composer (step 4) land:
 * workspaceId will come from the session, not the request body.
 */
export const spikeUploadSchema = presignUploadSchema.extend({
  durationSec: videoMetaSchema.shape.durationSec,
});
export type SpikeUploadInput = z.infer<typeof spikeUploadSchema>;

export const spikePublishSchema = z.object({
  workspaceId: z.string().min(1),
  videoId: z.string().min(1),
  socialAccountId: z.string().min(1),
  /** The spike uploads the whole video as one multipart part. */
  uploadId: z.string().min(1),
  etag: z.string().min(1),
  title: z.string().trim().min(1, "Add a title").max(100),
  /** Mock mode reads [fail:...] and [slow] tags from here. */
  caption: z.string().max(5000).optional(),
  /** YouTube's "made for kids" declaration: required, never defaulted (see youtubeOptionsSchema). */
  madeForKids: madeForKidsSchema,
});
export type SpikePublishInput = z.infer<typeof spikePublishSchema>;

/**
 * TikTok publish options, built from TikTok's Content Sharing Guidelines:
 *  - privacyLevel has NO default: the user must pick it from the creator's allowed options;
 *  - comment/duet/stitch are off by default (the user opts in, or the creator disabled them);
 *  - commercial content toggle is off by default; when on, at least one box must be ticked;
 *  - branded content cannot be private.
 */
export const tiktokOptionsSchema = z
  .object({
    privacyLevel: z.string().min(1, "Choose who can view this video"),
    allowComment: z.boolean().default(false),
    allowDuet: z.boolean().default(false),
    allowStitch: z.boolean().default(false),
    commercialContent: z.boolean().default(false),
    yourBrand: z.boolean().default(false),
    brandedContent: z.boolean().default(false),
    userConsented: z.literal(true, {
      errorMap: () => ({ message: "Agree to TikTok's Music Usage Confirmation to post" }),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.commercialContent && !v.yourBrand && !v.brandedContent) {
      ctx.addIssue({
        code: "custom",
        path: ["commercialContent"],
        message: "Select at least one: Your brand or Branded content",
      });
    }
    if (v.brandedContent && v.privacyLevel === "SELF_ONLY") {
      ctx.addIssue({
        code: "custom",
        path: ["privacyLevel"],
        message: "Branded content can't be private",
      });
    }
  });
export type TikTokOptions = z.infer<typeof tiktokOptionsSchema>;

export const YOUTUBE_PRIVACY = ["public", "unlisted", "private"] as const;
export type YouTubePrivacy = (typeof YOUTUBE_PRIVACY)[number];

/**
 * YouTube's video categories that a channel can pick (videoCategories.list, assignable ones).
 * Optional: without one, YouTube files the video under its default.
 */
export const YOUTUBE_CATEGORIES = {
  "1": "Film & Animation",
  "2": "Autos & Vehicles",
  "10": "Music",
  "15": "Pets & Animals",
  "17": "Sports",
  "19": "Travel & Events",
  "20": "Gaming",
  "22": "People & Blogs",
  "23": "Comedy",
  "24": "Entertainment",
  "25": "News & Politics",
  "26": "Howto & Style",
  "27": "Education",
  "28": "Science & Technology",
  "29": "Nonprofits & Activism",
} as const;
export type YouTubeCategoryId = keyof typeof YOUTUBE_CATEGORIES;
const YOUTUBE_CATEGORY_IDS = Object.keys(YOUTUBE_CATEGORIES) as [YouTubeCategoryId, ...YouTubeCategoryId[]];

/** YouTube's limit on all tags together, counted its way (see youtubeTagsLength). */
export const YOUTUBE_TAGS_MAX_CHARS = 500;

/** How YouTube counts tags toward 500: each tag's length, plus a comma between tags, plus quotes around a tag with a space. */
export function youtubeTagsLength(tags: readonly string[]): number {
  return tags.reduce((sum, t, i) => sum + t.length + (/\s/.test(t) ? 2 : 0) + (i > 0 ? 1 : 0), 0);
}

/**
 * YouTube publish options. The worker uploads as private regardless until the YouTube API audit
 * passes (YOUTUBE_AUDIT_PASSED, docs/YOUTUBE.md); the choice is stored so it applies after that.
 * madeForKids has no default (madeForKidsSchema above). Tags and category are optional.
 */
export const youtubeOptionsSchema = z.object({
  privacyStatus: z.enum(YOUTUBE_PRIVACY).default("private"),
  madeForKids: madeForKidsSchema,
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(100)
        .refine((t) => !/[<>,]/.test(t), "Tags can't contain <, > or commas"),
    )
    .max(100)
    .refine((tags) => youtubeTagsLength(tags) <= YOUTUBE_TAGS_MAX_CHARS, `YouTube allows up to ${YOUTUBE_TAGS_MAX_CHARS} characters of tags in total`)
    .optional(),
  categoryId: z.enum(YOUTUBE_CATEGORY_IDS).optional(),
});
export type YouTubeOptions = z.infer<typeof youtubeOptionsSchema>;

/** YouTube refuses these in titles and descriptions. */
export const YOUTUBE_FORBIDDEN_CHARS = /[<>]/;

/** One target in a publish request: which account, plus optional per-platform overrides. */
export const targetInputSchema = z.object({
  socialAccountId: z.string().min(1),
  platform: z.enum(PLATFORMS),
  captionOverride: z.string().max(5000).optional(),
  titleOverride: z.string().max(100).optional(),
  platformOptions: z.record(z.unknown()).optional(),
});

/**
 * POST /api/posts. No workspaceId: the server takes it from the session (CLAUDE.md rule 1).
 * `requestId` is made once per Publish click, so a double click or a retried request returns the
 * same post. Each target's platformOptions must pass that platform's schema.
 */
export const createPostSchema = z
  .object({
    requestId: z.string().uuid(),
    videoId: z.string().min(1),
    sharedTitle: z.string().max(100).optional(),
    sharedCaption: z.string().max(5000).optional(),
    targets: z.array(targetInputSchema).min(1, "Pick at least one account"),
    /** Phase 2. ISO string in UTC; the UI converts from the user's timezone. */
    scheduledAt: z.string().datetime().optional(),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.targets.forEach((t, i) => {
      if (seen.has(t.socialAccountId)) {
        ctx.addIssue({ code: "custom", path: ["targets", i, "socialAccountId"], message: "Each account can only be picked once" });
      }
      seen.add(t.socialAccountId);
      const caption = t.captionOverride ?? v.sharedCaption ?? "";
      const limit = TEXT_LIMITS[t.platform].caption;
      if (caption.length > limit) {
        ctx.addIssue({ code: "custom", path: ["targets", i, "captionOverride"], message: `Captions on this platform are limited to ${limit} characters` });
      }
      if (t.platform === "YOUTUBE") {
        const title = (t.titleOverride ?? v.sharedTitle ?? "").trim();
        if (!title) ctx.addIssue({ code: "custom", path: ["targets", i, "titleOverride"], message: "YouTube needs a title" });
        if (YOUTUBE_FORBIDDEN_CHARS.test(title) || YOUTUBE_FORBIDDEN_CHARS.test(caption)) {
          ctx.addIssue({ code: "custom", path: ["targets", i, "captionOverride"], message: "YouTube doesn't allow < or > in titles or captions" });
        }
      }
      const schema = t.platform === "TIKTOK" ? tiktokOptionsSchema : t.platform === "YOUTUBE" ? youtubeOptionsSchema : null;
      if (!schema) return;
      const r = schema.safeParse(t.platformOptions ?? {});
      if (!r.success) {
        for (const issue of r.error.issues) {
          ctx.addIssue({ ...issue, path: ["targets", i, "platformOptions", ...issue.path] });
        }
      }
    });
  });
export type CreatePostInput = z.infer<typeof createPostSchema>;

/** "Who is it for?" on the first-run workspace screen; mirrors the db enum WorkspacePurpose. */
export const WORKSPACE_PURPOSES = ["OWN", "CLIENT", "TEAM"] as const;
export type WorkspacePurpose = (typeof WORKSPACE_PURPOSES)[number];
export const WORKSPACE_NAME_MAX = 60;

/** The first-run "Create your first workspace" form, checked in the browser and again on the server. */
export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the workspace a name.")
    .max(WORKSPACE_NAME_MAX, `Keep the name to ${WORKSPACE_NAME_MAX} characters or fewer.`),
  purpose: z.enum(WORKSPACE_PURPOSES),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

// ── Email and password sign-in ──────────────────────────────────────────────
// Checked in the browser for inline errors and again on the server. The server never says whether
// an email has an account: these only check the shape of what was typed.

export const NAME_MAX = 80;

export const emailSchema = z
  .string({ required_error: "Enter your email address." })
  .trim()
  .toLowerCase()
  .min(1, "Enter your email address.")
  .max(254, "That email address is too long.")
  .email("Enter a valid email address, like name@example.com.");

/** A password being chosen (sign up, reset). Logging in uses only `min(1)`, so old rules never lock anyone out. */
export const newPasswordSchema = z
  .string({ required_error: "Choose a password." })
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Use ${PASSWORD_MAX} characters or fewer.`)
  .refine((p) => !isCommonPassword(p), "That password is too easy to guess. Try a longer phrase.");

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(NAME_MAX, `Keep your name to ${NAME_MAX} characters or fewer.`),
  email: emailSchema,
  password: newPasswordSchema,
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const logInSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: "Enter your password." }).min(1, "Enter your password.").max(PASSWORD_MAX),
});
export type LogInInput = z.infer<typeof logInSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

/** The token from the reset link: 32 random bytes, base64url (43 characters). */
export const authTokenSchema = z.string().regex(/^[\w-]{43}$/, "This link isn't valid.");

export const resetPasswordSchema = z.object({ token: authTokenSchema, password: newPasswordSchema });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/* ───────────── Stats post picker ───────────── */

/** Posts per page in the Stats picker; "Load more" fetches the next page. */
export const STATS_POSTS_PAGE = 30;
export const STATS_SEARCH_MAX = 100;

/** GET /api/stats/posts query: a title search, the page to continue from, and whether to include removed posts. */
export const statsPostsQuerySchema = z
  .object({
    q: z.string().trim().max(STATS_SEARCH_MAX, `Keep the search to ${STATS_SEARCH_MAX} characters.`).default(""),
    cursor: z.string().regex(/^[\w-]{1,40}$/, "That page link isn't valid.").optional(),
    removed: z.enum(["0", "1"]).default("0"),
  })
  .strict();
export type StatsPostsQuery = z.infer<typeof statsPostsQuerySchema>;

/** POST /api/posts/:id/archive: remove the post from Vywal (true) or restore it (false). */
export const archivePostSchema = z.object({ archived: z.boolean({ required_error: "Say whether to remove or restore the post." }) }).strict();
export type ArchivePostInput = z.infer<typeof archivePostSchema>;

// ── Waitlist (landing page) ──────────────────────────────────────────────────

export const WAITLIST_ROLES = ["creator", "manager", "agency", "other"] as const;
export type WaitlistRoleInput = (typeof WAITLIST_ROLES)[number];
export const WAITLIST_PLATFORMS = ["youtube", "tiktok", "instagram", "other"] as const;
export type WaitlistPlatform = (typeof WAITLIST_PLATFORMS)[number];

/**
 * The landing page's waitlist form. Role and platforms are optional; an empty select means "not
 * said". Unknown values are rejected rather than stored. The Turnstile token is checked separately.
 */
export const waitlistJoinSchema = z.object({
  email: emailSchema,
  role: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(WAITLIST_ROLES).optional()),
  platforms: z
    .array(z.enum(WAITLIST_PLATFORMS, { errorMap: () => ({ message: "Pick platforms from the list." }) }))
    .max(WAITLIST_PLATFORMS.length)
    .default([])
    .transform((list) => [...new Set(list)]),
});
export type WaitlistJoinInput = z.infer<typeof waitlistJoinSchema>;

/** The single-use code in an invite link (?invite=), same shape as the auth tokens. */
export const inviteCodeSchema = z.string().regex(/^[\w-]{43}$/, "This invite link isn't valid.");

// ── Admin email campaigns (/admin/emails) ────────────────────────────────────

export const EMAIL_TEMPLATES = ["BETA_INVITE", "ANNOUNCEMENT", "PLAIN"] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number];
/** SELECTED_WAITLIST is made only by "Invite selected" on the Waitlist page, never picked in Compose. */
export const EMAIL_AUDIENCES = ["WAITLIST_NOT_INVITED", "WAITLIST_ALL", "PRODUCT_UPDATES", "SINGLE", "SELECTED_WAITLIST"] as const;
export type EmailAudienceKey = (typeof EMAIL_AUDIENCES)[number];
export const WAITLIST_AUDIENCES: ReadonlySet<EmailAudienceKey> = new Set(["WAITLIST_NOT_INVITED", "WAITLIST_ALL", "SELECTED_WAITLIST"]);

export const EMAIL_SUBJECT_MAX = 120;
export const EMAIL_PREHEADER_MAX = 150;
export const EMAIL_BODY_MAX = 5000;
export const EMAIL_PARAGRAPHS_MAX = 20;
export const EMAIL_BUTTON_LABEL_MAX = 40;
export const EMAIL_SELECTED_MAX = 500;

/** The body's paragraphs: split on blank lines, each trimmed, empty ones dropped. */
export function emailParagraphs(body: string): string[] {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s*\r?\n\s*/g, " ").trim())
    .filter(Boolean);
}

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((v) => (v ? v : undefined));

/**
 * A campaign as the admin composes it. Checked in the browser and again in the server action;
 * the worker only ever reads rows this produced.
 */
export const emailCampaignSchema = z
  .object({
    audience: z.enum(EMAIL_AUDIENCES, { errorMap: () => ({ message: "Choose who gets this email." }) }),
    template: z.enum(EMAIL_TEMPLATES, { errorMap: () => ({ message: "Choose a template." }) }),
    subject: z
      .string({ required_error: "Add a subject." })
      .trim()
      .min(1, "Add a subject.")
      .max(EMAIL_SUBJECT_MAX, `Keep the subject to ${EMAIL_SUBJECT_MAX} characters or fewer.`),
    preheader: z
      .string()
      .trim()
      .max(EMAIL_PREHEADER_MAX, `Keep the preview text to ${EMAIL_PREHEADER_MAX} characters or fewer.`)
      .default(""),
    body: z
      .string({ required_error: "Write the message." })
      .trim()
      .min(1, "Write the message.")
      .max(EMAIL_BODY_MAX, `Keep the message to ${EMAIL_BODY_MAX} characters or fewer.`)
      .refine((b) => emailParagraphs(b).length <= EMAIL_PARAGRAPHS_MAX, `Use ${EMAIL_PARAGRAPHS_MAX} paragraphs or fewer.`),
    buttonLabel: optionalText(EMAIL_BUTTON_LABEL_MAX, `Keep the button label to ${EMAIL_BUTTON_LABEL_MAX} characters or fewer.`),
    buttonUrl: optionalText(500, "That link is too long."),
    replyTo: z
      .union([z.literal(""), emailSchema])
      .optional()
      .transform((v) => (v ? v : undefined)),
    singleEmail: z
      .union([z.literal(""), emailSchema])
      .optional()
      .transform((v) => (v ? v : undefined)),
    selectedIds: z.array(z.string().min(1).max(64)).max(EMAIL_SELECTED_MAX).optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (c.template === "BETA_INVITE" && !WAITLIST_AUDIENCES.has(c.audience) && c.audience !== "SINGLE") {
      issue("template", "Beta invites go to waitlist members only.");
    }
    if (c.audience === "SINGLE" && !c.singleEmail) issue("singleEmail", "Enter the address to send to.");
    if (c.audience === "SELECTED_WAITLIST" && !c.selectedIds?.length) issue("selectedIds", "Select at least one person.");
    if (c.template === "PLAIN" && (c.buttonLabel || c.buttonUrl)) issue("buttonUrl", "A plain message has no button.");
    if (c.template !== "BETA_INVITE" && Boolean(c.buttonLabel) !== Boolean(c.buttonUrl)) {
      issue(c.buttonLabel ? "buttonUrl" : "buttonLabel", "Add both a button label and a link, or neither.");
    }
    if (c.buttonUrl && c.template !== "BETA_INVITE") {
      let ok = false;
      try {
        ok = new URL(c.buttonUrl).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) issue("buttonUrl", "Use a full https:// link.");
    }
  });
export type EmailCampaignInput = z.infer<typeof emailCampaignSchema>;

/** Just the audience fields, for counting recipients while the admin is still writing. */
export const campaignAudienceSchema = z
  .object({
    audience: z.enum(EMAIL_AUDIENCES, { errorMap: () => ({ message: "Choose who gets this email." }) }),
    singleEmail: z
      .union([z.literal(""), emailSchema])
      .optional()
      .transform((v) => (v ? v : undefined)),
    selectedIds: z.array(z.string().min(1).max(64)).max(EMAIL_SELECTED_MAX).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.audience === "SINGLE" && !c.singleEmail)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["singleEmail"], message: "Enter the address to send to." });
    if (c.audience === "SELECTED_WAITLIST" && !c.selectedIds?.length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["selectedIds"], message: "Select at least one person." });
  });
