# YouTube

How YouTube connect works and how to switch it from mock to real. Read this before touching YouTube code.

## Two Google flows, never mixed (CLAUDE.md rule 3)

| | Google sign-in | YouTube connect |
| --- | --- | --- |
| Purpose | Who the user is | Permission to post to a channel |
| Env | `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI` |
| Scopes | `openid email profile` | `youtube.upload`, `youtube.readonly` only |
| Stored in | `AuthAccount` | `SocialAccount` (tokens encrypted) |
| Code | `apps/web/src/lib/auth.ts` | `apps/web/src/lib/youtube-connect.ts`, `packages/shared/src/server/youtube/` |

Use a separate OAuth client for each, even in the same Google Cloud project.

## The flow

1. **Connect account → YouTube → Continue to YouTube** calls `/api/oauth/youtube/start`. Only editors and admins can do this. It stores a hashed `state` and an encrypted PKCE verifier in `OAuthState`, sets a cookie that ties the `state` to this browser, and redirects to Google with `access_type=offline` and `prompt=consent`, so Google always returns a refresh token.
2. Google sends the browser to `/api/oauth/youtube/callback`. The callback:
   - checks the `state` against the cookie, the workspace, the user, the expiry and the platform, and allows it only once;
   - exchanges the code;
   - refuses the connection if the user unticked "Manage your YouTube videos" (`?error=scope`), or if the Google account has no channel (`?error=no_channel`). In both cases it revokes the grant;
   - looks up the channel the user picked and upserts a `SocialAccount` keyed on the channel id.
3. The worker's `YouTubeAdapter` refreshes the access token before publishing. If Google refuses the refresh, the worker marks the account `EXPIRED`, and **Accounts** shows **Reconnect**. Reconnecting updates the same row.
4. **Disconnect** revokes the grant at Google (using the refresh token, which ends the whole grant), then deletes the stored tokens.

## Mock mode

With `PLATFORM_DRIVER=mock`, Continue goes to `/mock/youtube/authorize`, a stand-in for Google's consent screen. **Allow** connects "Mock Channel". Under **Test other outcomes** you can also simulate an unticked upload permission or a Google account with no channel. The callback code is the same one the real flow uses.

## Switching to real (Kola)

1. In Google Cloud (the project's shared account), create a project and enable **YouTube Data API v3**.
2. **OAuth consent screen**: External, app name **Vywal**, the support email, the privacy policy and terms URLs on the live domain, and an authorised domain. Add the scopes `.../auth/youtube.upload` and `.../auth/youtube.readonly`.
3. **Credentials → Create OAuth client ID → Web application**, named "Vywal YouTube". Add these redirect URIs:
   - `http://localhost:3000/api/oauth/youtube/callback`
   - `https://<domain>/api/oauth/youtube/callback`
   - `http://127.0.0.1:53682/callback`, only if you use the worker's dev `connect:youtube` script.
4. Set `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `YOUTUBE_REDIRECT_URI`:
   - locally in `.env`;
   - on Vercel, all three;
   - on Render (the worker), the client id and secret, which it needs for token refresh.

   Then remove `PLATFORM_DRIVER=mock`.
5. While the consent screen is in **Testing**, only the test users you add can connect, and Google expires their refresh tokens after **7 days**. Expect **Reconnect** weekly until the app is published.
6. Publishing the app with these scopes needs Google's verification. Uploads also stay private until the YouTube API audit passes. Both take weeks, so start early.
7. When the audit passes, set `YOUTUBE_AUDIT_PASSED=true` on Vercel and Render. Until then the worker uploads every video as private, and the composer says so under Visibility. Afterwards the worker uses the visibility chosen in the composer.

## Posting from the composer

YouTube and TikTok accounts can go in the same post. Each gets its own queue job, so one failing doesn't block the other.
- **Title:** the shared title is YouTube's. It is required, up to 100 characters, and can't contain `<` or `>`. TikTok has no title.
- **Customize for YouTube:** gives YouTube its own title and caption. **Customize for TikTok** gives TikTok its own caption.
- **Made for kids:** "Is this video made for kids?" is required and has no default. It is the creator's own legal declaration to YouTube (COPPA), so Vywal never answers it for them:
  - the composer and the `/spike` page block Publish until it is answered;
  - the server refuses a YouTube target without it;
  - the worker fails the post rather than upload without it.
- **Server checks:** the server re-checks everything with `createPostSchema`.
- **Composer rules:** they live in `apps/web/src/lib/composer-form.ts`.
