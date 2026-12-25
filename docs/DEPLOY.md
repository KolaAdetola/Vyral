# Deploying (Vercel web, Render worker)

The web app (`apps/web`) runs on Vercel. The worker (`apps/worker`) runs separately on Render; see [Worker (Render)](#worker-render). `main` deploys automatically; production is a manual promote (see CLAUDE.md).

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

## Worker (Render)

A Render **Web Service** from the repo root (leave **Root Directory** blank).

| Setting | Value |
| --- | --- |
| Build Command | `pnpm install --frozen-lockfile && pnpm --filter @vywal/worker build` |
| Start Command | `NODE_ENV=production pnpm --filter @vywal/worker start` |
| Health Check Path | `/health` |
| Node | 22 or newer (`engines` in the root `package.json`; set `NODE_VERSION` if Render picks an older one) |

- `build` generates the Prisma client and typechecks; it emits nothing. `start` runs the TypeScript with `tsx`, as `dev` does, because `@vywal/db` and `@vywal/shared` ship as TypeScript source.
- Set `NODE_ENV=production` in the Start Command, not as a Render environment variable: during the build it would make pnpm skip devDependencies, and `prisma generate` and `tsc` need them.
- If the build says `pnpm: command not found`, put `corepack enable && ` in front of the Build Command (the root `packageManager` pins pnpm).
- The worker listens on `PORT`, which Render sets. `/health` answers `ok` even when the job runner failed to start (so the service doesn't crash-loop): after a deploy, check the log for `worker: listening for publish and metrics jobs`. A missing setting is logged as `worker: failed to start jobs: ...`.
- Free instances sleep after about 15 idle minutes; cron-job.org pings `/health` (see `docs/TECH_DOC.md`).

Worker environment variables:

| Variable | |
| --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | Required. Same database as the web app. pg-boss uses `DIRECT_URL` (port 5432) |
| `TOKEN_ENCRYPTION_KEY` | Required. The same key as the web app, or stored tokens can't be decrypted |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Required (storage defaults to R2) |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | Required for YouTube jobs |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | Required for TikTok jobs (all three, same values as the web app) |
| `TIKTOK_USE_PKCE` | Optional; same as the web app |
| `YOUTUBE_AUDIT_PASSED`, `BILLING_ENABLED` | Optional; match the web app |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | Optional |
| `STORAGE_DRIVER`, `PLATFORM_DRIVER` | Optional; leave unset (`r2`, `real`). `local` and `mock` refuse to run in production |

At least one platform must be configured or the job runner won't start. Not used by the worker: `YOUTUBE_REDIRECT_URI`, the `AUTH_*` variables, `APP_URL`, `LOCAL_STORAGE_DIR`, `STORAGE_SIGNING_SECRET`.
