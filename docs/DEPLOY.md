# Deploying the web app (Vercel)

The web app (`apps/web`) runs on Vercel. The worker runs separately on Render (not covered here yet). `main` deploys automatically; production is a manual promote (see CLAUDE.md).

## One-time setup

1. In Vercel, **Add New → Project** and import the GitHub repo.
2. **Root Directory:** `apps/web`. Leave **Include files outside the root directory** on (the app imports `packages/db` and `packages/shared`).
3. Framework, build and install commands come from `apps/web/vercel.json`. The build runs `prisma generate` first, because Vercel caches `node_modules` and would otherwise ship a stale or missing Prisma client.
4. **Settings → Build → Node.js Version:** 22.x.
5. Add the environment variables below, then deploy.
6. **Settings → Domains:** add the Vywal domain and create the DNS records Vercel shows at the registrar.

## Environment variables

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase pooled string (port 6543, `?pgbouncer=true`) |
| `DIRECT_URL` | Supabase session pooler or direct string (port 5432) |
| `AUTH_SECRET` | New value for the live site: `openssl rand -base64 32` |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google sign-in OAuth client |
| `CONTACT_EMAIL` | Shown on /privacy and /terms for privacy and deletion requests. Those pages are built at deploy time, so redeploy after changing it |
| `TOKEN_ENCRYPTION_KEY` | 32 bytes, base64. Must be the key that encrypted the tokens already in this database |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Needed for uploads; until R2 exists, uploads fail and the rest works. The bucket's CORS must allow `PUT` from `https://<domain>` |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | Needed for TikTok connect; see `docs/TIKTOK.md` |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI` | Needed for YouTube connect (`https://<domain>/api/oauth/youtube/callback`); a separate OAuth client from sign-in, see `docs/YOUTUBE.md`. The worker needs the id and secret too |
| `BILLING_ENABLED` | Leave unset (or `false`) for the closed beta. `true` enforces plan limits; set it on both web and worker |
| `PRICE_USD_CREATOR`, `PRICE_USD_MANAGER`, `PRICE_USD_CREDIT_PACK` | Optional USD prices shown under the naira ones on /app/billing |
| `YOUTUBE_AUDIT_PASSED` | Leave unset until the YouTube API audit passes, then `true` on both web and worker |

Sentry (optional, free Developer plan; nothing is sent while the DSNs are unset):

| Variable | Notes |
| --- | --- |
| `SENTRY_DSN` | Server errors. Set it on the Render worker too |
| `NEXT_PUBLIC_SENTRY_DSN` | Browser errors and the `upload.video` spans (upload speed and failure rate). Read at build time, so redeploy after changing it |
| `SENTRY_ENVIRONMENT` | Optional; defaults to Vercel's `production` / `preview` |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Vercel only, to upload source maps at build time. Without them stack traces are minified |

Every event is scrubbed before it's sent (`packages/shared/src/telemetry.ts`): no cookies, request bodies, URL query strings or token-shaped strings, and only the user's id.

Never set these on Vercel: `STORAGE_DRIVER=local`, `PLATFORM_DRIVER=mock` (both refuse to run in production), `AUTH_DEV_LOGIN`, `SPIKE_ENABLED`. Unset, the drivers default to `r2` and `real`. `AUTH_URL` is not needed on Vercel; Auth.js detects the host.

## Google sign-in on the live domain

In the Google Cloud OAuth client, add:
- Authorised JavaScript origin: `https://<domain>`
- Authorised redirect URI: `https://<domain>/api/auth/callback/google`

On the consent screen, add the domain under authorised domains and set the privacy and terms links to `https://<domain>/privacy` and `https://<domain>/terms`.

## Database

Migrations are not run by the Vercel build. Apply them with `pnpm db:migrate` (dev) or `prisma migrate deploy` against the target database before merging a PR that adds one.

Use a separate Supabase project for the live site once real users sign up, so local development (seed users, mock accounts) never writes to it.
