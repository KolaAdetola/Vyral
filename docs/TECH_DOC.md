# Vywal: High-Level Technical Document (v1.1)

Owner: Kola (solo until the MVP, then with Femi). Condensed from the Draft v1 PDF, with three fixes: the worker uses **pg-boss** (not BullMQ), there is **no Redis** locally or in prod, and the schedule assumes full-time work.

## 1. Overview

Vywal is a web platform where creators and social media managers upload a video once and publish to multiple platforms (YouTube and TikTok in the MVP, Instagram next), then track each post's performance from one place. Nigeria-first: works on mobile and slow connections, supports NGN and USD.

Architecture must serve: one upload, many destinations with per-platform captions and rules; reliable publishing (95% success target, retries, clear errors); workspaces so a manager can handle several clients without mixing accounts; cheap to run early, easy to scale the heavy parts (publishing, video processing).

## 2. Scope by phase

| Phase         | Goal                                                  | Headline features                                                                             |
| ------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 0 Foundation  | Everything blocked work needs                         | Monorepo, CI, hosting, DB schema, adapter interface, platform approvals started               |
| 1 MVP         | Upload once, publish to YouTube and TikTok, see stats | Auth, workspaces, upload, composer, publishing engine, basic stats                            |
| 2 Core growth | Make it sellable                                      | Instagram, scheduling, FFmpeg trim/crop, notifications, Paystack billing, analytics dashboard |
| 3 Expansion   | Widen reach                                           | More platform adapters, client reports, captions and text overlays                            |

MVP video limits: MP4 or MOV, up to 60 seconds, up to 200 MB. (Raised from 50 MB: a 60-second 1080p phone video is often 90 to 150 MB, so 50 MB would reject many creators' files. YouTube and TikTok accept far larger files, so the cap is ours, and R2 has no egress fees.)

## 3. Tech stack

| Layer            | Choice                                         | Why                                              |
| ---------------- | ---------------------------------------------- | ------------------------------------------------ |
| Language         | TypeScript everywhere                          | One language across web, worker, shared code     |
| Web app          | Next.js + Tailwind + shadcn/ui                 | Fast UI work, good mobile support, easy deploys  |
| API              | Next.js route handlers / server actions        | Fewer moving parts for two people                |
| Database         | PostgreSQL (Supabase)                          | Relational data, strong integrity                |
| ORM              | Prisma                                         | Typed queries, migrations, shared across apps    |
| Queue            | pg-boss (Postgres)                             | Retries, backoff, delayed jobs, no extra service |
| Worker           | Node.js service in `apps/worker`               | Publishing, metrics, later FFmpeg                |
| Object storage   | Cloudflare R2 (S3-compatible)                  | No egress fees, important for video              |
| Auth             | Auth.js with Postgres                          | Free, fits Next.js, we own user data             |
| Payments         | Paystack                                       | NGN and USD, subscriptions, webhooks             |
| Video processing | FFmpeg (Phase 2)                               | Trim and reframe to 9:16, 1:1, 16:9              |
| Errors/logging   | Sentry (or similar)                            | Catch publish failures early                     |
| CI/CD            | GitHub Actions                                 | Already agreed                                   |
| Hosting          | Vercel (web), free Render web service (worker) | Free tiers, quick setup                          |

## 4. Architecture

Components: **web app** (UI + API: auth, workspaces, composer, library, dashboards); **worker** (separate deployable: pulls jobs from Postgres queue, talks to YouTube/TikTok/Instagram; deployed as a free Render web service with a `/health` endpoint pinged by a cron bot); **PostgreSQL** (source of truth); **queue** (pg-boss in Postgres); **R2** (videos and thumbnails).

Publish flow (most important path):

1. User picks a video and the upload starts immediately. The browser uploads straight to R2 in resumable parts (the server never handles file bytes) while the user writes the caption in the composer.
2. User opens the composer, picks accounts, writes the shared caption, adds per-platform overrides.
3. On publish, the API validates the request, creates a `posts` row plus one `post_targets` row per platform, and enqueues one job per target.
4. The worker picks up each job, refreshes the token if needed, and calls the platform adapter's `publish()`.
5. On success, the worker stores the post ID and URL and marks the target `PUBLISHED`. On failure the queue retries with backoff; after the last attempt the target is `FAILED` with a readable error.
6. A scheduled metrics job calls each adapter's `fetchMetrics()` and writes normalized rows into `metrics`.

Why direct-to-R2: keeps large files off our servers, avoids serverless request size limits, faster on weak connections.

## 5. Repository structure

pnpm-workspaces monorepo: `apps/web`, `apps/worker`, `packages/db` (Prisma schema, migrations, client), `packages/shared` (types, Zod schemas, adapter and queue interfaces), `.github/workflows`. `packages/shared` and `packages/db` are imported by both apps.

## 6. Data model

Every tenant-owned table carries `workspaceId`, and every query is scoped by it. Source of truth is `packages/db/prisma/schema.prisma`. Tables: users, auth_accounts (Google sign-in identity), verification_tokens, workspaces, memberships (admin/editor/viewer), social_accounts, videos, posts, post_targets, metrics, subscriptions (P2), notifications (P2).

Relationships: a user has many memberships; a workspace has many social accounts, videos and posts; a post has many post targets; a post target has many metric snapshots.

Notes: tokens stored encrypted (key in env secrets, never in the DB); metrics are snapshots over time; index `workspaceId` on every tenant table, plus `(postId)` and `(socialAccountId)` on `post_targets`.

## 7. Multi-tenancy, auth, permissions

**Auth.** Auth.js with email/password and Google sign-in, email verification and password reset. Google sign-in (identity) is a completely separate flow from the YouTube OAuth connection (publishing permission). They use different scopes and must never be mixed.

**Workspaces.** One user can belong to many workspaces. Social accounts, videos, posts and billing belong to the workspace, not the user, so if a manager leaves the client's accounts stay.

**Roles.** Admin: manage members, billing, connected accounts and everything below. Editor: upload, compose, publish. Viewer: read-only, including analytics.

**Enforcement.** One permission layer in the API resolves the current workspace and role on every request, and every query is scoped by `workspaceId`. Workspace isolation tests (user in A cannot read or write B) before launch.

## 8. Platform integrations

Adapter interface (in `packages/shared`): `publish`, `fetchMetrics`, `refreshToken`, plus `validate` (composer warnings) and optional `getCreatorInfo` (TikTok). Every platform error maps to `AUTH_EXPIRED | RATE_LIMITED | INVALID_MEDIA | PLATFORM_DOWN | UNKNOWN`.

| Platform              | Phase | Notes                                                                                                                           |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------- |
| YouTube               | 1     | Data API, OAuth consent screen and API audit needed. Until audited, uploads can be restricted to private.                       |
| TikTok                | 1     | Content Posting API. Needs developer approval and the app built first (see `docs/TIKTOK.md`). Unaudited apps post private only. |
| Instagram             | 2     | Meta Graph API with app review. Needs a publicly reachable video URL, served from R2.                                           |
| X, LinkedIn, Facebook | 3     | Implement the same adapter interface.                                                                                           |

Approvals take longest and can't be sped up, so they start in Phase 0 and run in the background.

## 9. Upload and storage

Upload speed matters most for Nigerian mobile connections, and a slow connection should only ever cost the user one upload, because publishing runs from the worker's server connection.

- **Direct to R2, in parts.** The API creates an S3 multipart upload and signs each part. The browser sends 8 MB parts, 3 in parallel, retries each failed part on its own with backoff, and resumes after a dropped connection or a refresh (upload state is saved in the browser). Uppy's S3 plugin can do the resume, retry and progress. Part size is 5 MiB or more, as R2 requires (except the last part). The API aborts abandoned uploads so they don't sit in the bucket.
- **Upload starts on file select.** The user writes the caption and picks accounts while the video uploads. Publish unlocks when the upload completes.
- **The user can leave after the upload.** The post shows as queued, and the worker publishes. Uploads can pause when a mobile browser is backgrounded, especially iOS, so keep the screen awake with the Wake Lock API and tell users to keep the tab open until it finishes.
- **Validation.** Client-side first (type, size, duration), then server-side again before accepting. Limits: MP4 or MOV, up to 60 seconds, up to 200 MB (see section 2).
- **Bucket.** Private. Use a European location hint, the closest region to Lagos (check Cloudflare's current list when creating the bucket). Playback and platform handoff use short-lived signed URLs (Instagram needs a public URL at publish time, Phase 2).
- **Worker.** Stream from R2 to the platform in chunks. Never buffer a whole video in memory (free Render has about 512 MB of RAM).
- **Thumbnail.** Captured in the browser in the MVP (no FFmpeg yet), generated while the upload runs.
- **Measure it.** Log upload speed and failure rate to Sentry. Test with DevTools "Slow 3G" and "Fast 3G" throttling and with a real file on a real Nigerian mobile connection.
- **Later.** In-browser compression (WebCodecs, or ffmpeg.wasm which is heavy on phones) to shrink big phone videos before upload.
- Deleting a video or account removes the R2 objects too.

## 10. Publishing engine

One job per post target. Job states map to `post_targets.status`: queued, posting, published, failed. Retries use exponential backoff for transient errors (rate limit, platform down); auth errors and invalid media fail fast with a clear message. Idempotency keys per target so a retry can never double-post. Scheduling (Phase 2) uses delayed jobs with the user's timezone stored and converted to UTC. The metrics job runs on a schedule with a per-platform fetch frequency that respects API quotas.

## 11. Billing (Phase 2)

Paystack subscriptions in NGN or USD, subscription lives on the workspace. Signature-verified webhooks update `subscriptions`; the app trusts the database, not the client. Plan limits enforced in the API with upgrade prompts in the UI. Tiers and prices undecided.

## 12. Security

Encrypt OAuth tokens at rest and rotate the key if exposed. Hash passwords with a modern algorithm, require email verification. Workspace isolation on every query, covered by automated tests. Validate all input with shared Zod schemas on client and server. Verify Paystack webhook signatures. Never log tokens or full request bodies. Rate limit auth endpoints and the upload-URL endpoint. Provide account and data deletion. Privacy policy and terms must exist before platform app reviews.

## 13. Environments, hosting, cost

| Environment | Purpose                     | Notes                                                                                |
| ----------- | --------------------------- | ------------------------------------------------------------------------------------ |
| Local       | Day-to-day dev              | Local or Supabase Postgres (no Redis), platform sandbox credentials                  |
| Staging     | Testing OAuth and approvals | Auto-deploys on merge to `main`. Real redirect URLs for Google and TikTok live here. |
| Production  | Real users                  | Manual promote or tag                                                                |

MVP runs at $0 on free tiers. First paid items: a $7/month Render instance for the worker, then a domain (about $10/year) before platform reviews (TikTok needs a real site, so buy it earlier than Phase 2). Get a USD virtual card early; Naira cards are often declined by hosting providers. Secrets live in the host's secret manager, never in the repo.

Zero-cost setup: the worker is a free Render web service with a `/health` endpoint; cron-job.org pings it every 10 minutes (free Render spins down after about 15 idle); a second scheduled job runs a cheap Supabase query so the free project doesn't pause; pg-boss uses the direct connection string, not the transaction pooler; the queue is behind an interface in `packages/shared` so pg-boss can be swapped for BullMQ and Redis; Vercel Hobby is non-commercial, so move or upgrade before charging users.

| Trigger                                          | What we pay for                | Rough cost                             |
| ------------------------------------------------ | ------------------------------ | -------------------------------------- |
| Jobs delayed or lost because the worker sleeps   | Paid Render instance           | $7/month                               |
| We start charging users                          | Vercel Pro or move the web app | about $20/month per user on Vercel Pro |
| Platform reviews need a real domain              | Domain name                    | about $10/year                         |
| Database hits free limit or pausing is a problem | Supabase paid plan             | check current pricing                  |
| FFmpeg arrives in Phase 2                        | Bigger worker instance         | depends on load, likely more than $7   |

## 14. GitHub workflow

`main` is protected. Short-lived feature branches (`feat/youtube-oauth`). One review from the other dev on every PR (self-review while solo). CI on every PR: install, lint, typecheck, test. Merge to `main` auto-deploys staging; production is a manual promote or tag. Prisma migrations are committed and run on deploy. Never edit the production database by hand. Keep PRs small.

## 15. Risks

| Risk                                                                     | Impact                               | Mitigation                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------------------------------- |
| Platform approvals delayed or restricted                                 | Cannot publish publicly              | Start in Phase 0, build against sandbox, keep legal pages ready                    |
| TikTok API is new to both of us                                          | Slower Phase 1                       | Spike the full publish path early: upload, queue job, post to YouTube, then TikTok |
| TikTok requires a built, live app before approval                        | Review blocked until the app exists  | Build YouTube first, TikTok in sandbox, record the demo, then apply                |
| Token expiry and revocation                                              | Silent publish failures              | Detect and show a reconnect prompt, refresh tokens ahead of time                   |
| Workspace data leaks                                                     | Serious trust problem                | Scoped queries everywhere plus automated isolation tests                           |
| FFmpeg cost and load (Phase 2)                                           | Slow or expensive worker             | Resource limits, temp cleanup, scale the worker separately                         |
| Naira card declines on hosting                                           | Cannot pay for infra                 | Get a USD virtual card early                                                       |
| Slow or flaky mobile uploads | Abandoned uploads, frustrated creators | Resumable multipart upload, start on select, keep screen awake, measure speed and failures |
| Free-tier limits (worker sleeps, Supabase pauses, Vercel non-commercial) | Delayed or lost jobs, forced upgrade | Cron keep-alive pings, jobs persisted in Postgres, cost triggers in section 13     |

Both devs are now full-time, so the old 6 to 8 hrs/week assumption no longer applies. Keep scope tight, small PRs, no gold plating.

## 16. Open decisions

Plan tiers, prices and limits for Paystack billing. Infra budget after the $0 phase and which trigger starts the first paid upgrade. Whether the free setup holds through the MVP (keep-alive pings, pg-boss on Supabase's direct connection). Which platform comes first in Phase 3. Whether billing moves into Phase 1.

**Recommended first move:** build the publish pipeline as an early spike (one video, upload to R2, a queue job, post to YouTube) before polishing any UI. It is the riskiest path, so prove it first.
