# TikTok integration notes

Sources (read August 2026): [App Review Guidelines](https://developers.tiktok.com/docs/en/app-review-guidelines), [Direct Post get started](https://developers.tiktok.com/docs/en/content-posting-api-get-started), [Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines). Re-check them before submitting; TikTok changes these.

## Order of work

1. Build and test YouTube first.
2. Register the TikTok developer account, create the app, and configure sandbox. Don't submit for review yet.
3. Build the TikTok adapter and the composer UI rules below against the sandbox.
4. Deploy to staging on a real domain with the privacy policy and terms visible.
5. Record the demo video (sandbox), then submit the app for review and request `video.publish`.

## Review requirements

- At least one demo video (up to 5, each up to 50 MB) showing the whole end-to-end flow. For a first review it must show the integration in the **sandbox**, on the same domain as the website URL you submit.
- A valid, official, fully developed website (not just a landing or login page). Privacy policy and terms links visible without opening a menu.
- A redirect URI for the web app. Request only the scopes you use (`video.publish` for Direct Post).
- "Apps that are still in development or testing will not be approved", and tools limited to your own team's accounts are not acceptable. Vywal serves creators and managers, so say so clearly on the site.

## Before approval (unaudited)

- All posts are forced private (`SELF_ONLY`).
- Max 5 users can post per 24 hours.
- After the audit passes there is still a daily per-creator cap (about 15 posts, shared across all clients).

## Composer UI rules (also encoded in `tiktokOptionsSchema`)

- Fetch creator info every time the post page renders and show the creator's nickname. If the creator can't post right now, stop and ask them to try later. Check duration against `max_video_post_duration_sec`.
- Title field the user can edit; no watermarks, logos or promo text added by us.
- Privacy status: a dropdown using the creator's `privacy_level_options`, with **no default**.
- Comment, Duet, Stitch checkboxes: unchecked by default; grey out any the creator has disabled. Photo posts only show comment.
- Commercial content disclosure toggle, **off by default**. When on, show "Your brand" and "Branded content" (multi-select); at least one must be chosen or Publish is disabled. Show the matching label prompts ("Promotional content" / "Paid partnership"). Branded content can't be private: disable "only me" or switch to public and tell the user why.
- Consent text before the Publish button: "By posting, you agree to TikTok's Music Usage Confirmation" (and the Branded Content Policy when branded).
- Show a preview. Send nothing to TikTok until the user has expressly consented. Tell the user it may take a few minutes to appear. Poll the publish status endpoint or handle webhooks.
- Use `PULL_FROM_URL` for files already on our servers (needs a verified domain or URL prefix); `FILE_UPLOAD` only for files on the user's device.
