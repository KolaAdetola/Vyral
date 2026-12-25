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
- A redirect URI for the web app. Request only the scopes you use: `user.info.basic` and `video.publish` for Direct Post. The scope sent is exactly `user.info.basic,video.publish`; `video.list` (Stats) is not requested yet.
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
- Vywal uses `FILE_UPLOAD` only (decided December 2026): the worker streams the video from storage to TikTok in chunks. It needs no verified domain or URL prefix and works with local storage in mock mode. `PULL_FROM_URL` (TikTok fetches from a verified URL) is a possible later optimisation.

## How it's built

| Piece | Where |
| --- | --- |
| TikTok API client (real and mock drivers, chunk plan, error mapping, PKCE helpers) | `packages/shared/src/server/tiktok/` |
| Connect: `GET /api/oauth/tiktok/start`, `GET /api/oauth/tiktok/callback`, fake consent page `/mock/tiktok/authorize` | `apps/web/src/app/api/oauth/tiktok/`, `apps/web/src/lib/tiktok-connect.ts` |
| Accounts page (connect, disconnect, reconnect) | `/app/accounts` |
| Composer rules (the list above) and the panel | `apps/web/src/lib/tiktok-form.ts`, `apps/web/src/components/tiktok-panel.tsx`, `/app/posts/new` |
| Worker adapter and mock | `apps/worker/src/adapters/tiktok.ts`, `tiktok.mock.ts` |

- **OAuth state.** `start` stores a SHA-256 hash of `state` plus an encrypted PKCE verifier in `OAuthState`, bound to the user and workspace, for 10 minutes, and sets an HttpOnly cookie binding it to the browser. The callback checks the cookie, user, workspace and expiry, and consumes the state once. Mock and real share this callback.
- **PKCE.** Always generated and stored, but sent to TikTok only with `TIKTOK_USE_PKCE=true`. TikTok documents PKCE for its mobile and desktop SDKs, not for web, and its desktop docs use a **hex** SHA-256 challenge (not RFC 7636 base64url). Check that before turning the flag on.
- **Tokens.** Access tokens last about **2 hours** and refresh tokens about 180 days. Every refresh **rotates** the refresh token, so the new one is always stored. The web app refreshes when a token is within 5 minutes of expiry. A refused refresh marks the account `EXPIRED` and the UI shows Reconnect. Disconnect revokes (best effort), deletes both tokens and marks the account `DISCONNECTED`.
- **Publishing.** creator_info check, then `video/init` (FILE_UPLOAD), then chunks PUT in order (a video of 10 MB or less goes whole; 10 to 20 MB is split into two near-equal chunks, because one declared 10 MB chunk carrying the whole video is rejected as `invalid_params`; above that, 10 MB chunks with the remainder on the last). The plan's numbers are logged (`tiktok: upload plan`), then status polled every 5 s for up to 10 minutes. The `publish_id` is saved only once TikTok has the whole file, so a retry resumes polling and never posts twice. `PostTarget.platformStatus` shows UPLOADING or PROCESSING while the status is POSTING.
- **Rate limits per user token.** creator_info 20/min, `video/init` 6/min, status fetch 30/min.
- **Errors.** Every TikTok `error.code` and `fail_reason` maps to a `PlatformError` in `packages/shared/src/server/tiktok/errors.ts`. The code is stored on `PostTarget.errorCode` and logged with TikTok's `error.message` and `log_id` (redacted, never tokens or bodies). Failures before any TikTok call have codes too: `adapter_not_configured` (TikTok settings missing on the worker), `token_decrypt_failed` (the worker's `TOKEN_ENCRYPTION_KEY` differs from the web app's), `storage_sign_failed` (R2 settings missing), `invalid_response` or `http_<status>` (TikTok sent no readable body), and `unexpected_<ErrorName>` for anything else.
- **Stats.** The worker reads view, like, comment and share counts with `video/query`, which needs scope `video.list`. Vywal does not request `video.list` yet, so a query for a public post fails with `scope_not_authorized`, the snapshot is skipped, and TikTok Stats stay empty.
  - **Public posts only.** TikTok only reports counts for public videos. A private (`SELF_ONLY`) post is stored under its `publish_id` (`v_pub...`), so it has no stats, and Stats says why. Before the audit every post is private, so TikTok stats stay empty until then.
  - **Adding `video.list` later.** Add it to `TIKTOK_SCOPES` and the review request; accounts connected before then must reconnect to grant it.

## Environment

| Variable | Mock mode | Real (sandbox or live) |
| --- | --- | --- |
| `PLATFORM_DRIVER` | `mock` | `real` (or unset) |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | not needed | from the TikTok app (sandbox keys for the sandbox) |
| `TIKTOK_REDIRECT_URI` | not needed | `https://<domain>/api/oauth/tiktok/callback`, registered in the TikTok app. Must be https. |
| `TIKTOK_USE_PKCE` | ignored | `false` unless TikTok asks for PKCE on web |
| `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, `DIRECT_URL` | needed | needed |
| `AUTH_SECRET` and `AUTH_DEV_LOGIN=true` (local) or `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` | needed | needed |

The mock refuses to run with `NODE_ENV=production`.

## Switching from mock to real

1. In the TikTok developer portal, open the **Vywal** app, add the Login Kit and Content Posting API products, enable `user.info.basic` and `video.publish`, and turn on Direct Post.
2. Register the redirect URI `https://<domain>/api/oauth/tiktok/callback`. Locally, use an https tunnel (for example Cloudflare Tunnel) pointing at `localhost:3000`, open the app through that URL, and set `AUTH_URL` and `APP_URL` to it, so the session cookie and the redirect share one origin.
3. Add the sandbox target TikTok account(s) to the sandbox.
4. In `.env` (and later the host's secret manager), set `PLATFORM_DRIVER=real`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and `TIKTOK_REDIRECT_URI`. Keep `STORAGE_DRIVER=local` or switch to R2; FILE_UPLOAD works with both.
5. Restart web and worker. The worker logs which platforms are configured.
6. Connect TikTok from `/app/accounts`, then post a short clip as **Only me** from `/app/posts/new`. Unaudited apps can only post `SELF_ONLY`; TikTok answers anything else with `unaudited_client_can_only_post_to_private_accounts`.
7. Record the sandbox demo video for the review on the same domain as the submitted website.
