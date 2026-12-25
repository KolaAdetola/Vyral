# Phases and plan (solo until MVP)

Kola is building alone until the MVP. Femi's original lane (infra, auth, workspaces, YouTube) is folded in, so scope is trimmed without changing the schema. `workspaceId` stays on every tenant table, so nothing needs rewriting when the cut features come back.

## Scope cuts for the solo MVP

| Feature | MVP | Comes back |
| --- | --- | --- |
| Auth | Google sign-in, plus email and password with verify and reset links (Auth.js, JWT sessions; emails via Resend, or printed to the console in no-cost mode) | Magic links, 2FA |
| Workspaces | One workspace, created on a first-run screen (`/welcome`) after the first sign-in; all queries still go through `workspaceDb()` | Switcher, invites and the roles UI after MVP |
| Post status | Simple list with retry | Richer status screen |
| Stats | Basic per-post views/likes/comments | Analytics dashboard (Phase 2) |
| Design | Small shadcn/ui set, mobile friendly, no polish pass | After MVP |
| Billing, Instagram, scheduling, FFmpeg | Not in MVP | Phase 2 |

## Build order

Phase 0 and the publish spike come first because they are the riskiest path.

### 0. Foundation
- [x] Monorepo, CI, GitHub repo (Femi), renamed to Vywal
- [x] Prisma schema v1, seed data, adapter interface, queue interface, Zod schemas (`packages/db`, `packages/shared`)
- [ ] Shared Gmail for the project, with 2-step verification, recovery email and Bitwarden
- [ ] Check the Vywal domain and social handles are free, then buy the domain (needed for Google and TikTok reviews)
- [ ] Supabase project from the shared account; run `pnpm db:migrate` and commit the first migration
- [ ] Cloudflare R2 bucket (private) + API token + CORS for browser uploads
- [ ] Vercel (web), Render free web service (worker), cron-job.org pings (worker `/health` every 10 min, plus a cheap Supabase query)
- [ ] USD virtual card for hosting

### 1. Publish spike (prove the riskiest path)
- [ ] Upload one video to R2 with a simple presigned PUT URL (the spike only; the resumable multipart upload comes in step 4)
- [ ] Enqueue a pg-boss job (direct connection string, not the pooler)
- [ ] Worker publishes it to YouTube (private upload is fine)

### 2. Auth and app shell
- [x] Auth.js with Google sign-in; first sign-in creates the user, then `/welcome` creates their first workspace (name + who it's for) and onboarding continues on Accounts and New post (dev sign-in for local testing with `AUTH_DEV_LOGIN=true`; not yet tried against a real Google client)
- [x] App shell: layout, nav, route guards, loading/empty/error states, small UI set (hand-written Tailwind primitives in `apps/web/src/components/ui`, no shadcn CLI)
- [x] Permission layer that resolves the current workspace on every request
- [x] Workspace-isolation tests (user in A cannot read or write B); the DB-backed ones run when `TEST_DATABASE_URL` is set

### 3. YouTube
- [ ] Google Cloud project, YouTube Data API v3, OAuth consent screen named **Vywal** (start the audit early; it takes longest)
- [x] YouTube OAuth connect: encrypted tokens, expiry/revoke detection, reconnect prompt, disconnect (works in mock mode; not yet tried against a real Google client, see `docs/YOUTUBE.md`)
- [x] YouTube adapter (`PlatformAdapter`)

### 4. Upload and composer
- [x] Resumable multipart upload to R2 (create, sign parts, list parts, complete, abort endpoints; hand-written engine, no Uppy; 8 MB parts, 3 in parallel, per-part retry with backoff, pause while offline, resume after refresh by picking the same file again; not yet tried against real R2)
- [x] Upload UI: starts on file select, progress bar, validation (200 MB, 60 s, MP4/MOV), thumbnail capture while uploading (one JPEG frame, sent to `/api/videos/:id/thumbnail`, checked on the server, stored at `ws/<id>/thumbs/<video>.jpg`), keep screen awake (Screen Wake Lock where the browser has it), "keep this tab open" notice
- [x] Video library (search, thumbnails, status, delete; posts already on YouTube or TikTok stay live)
- [ ] Log upload speed and failure rate to Sentry (done: one `upload.video` span per attempt with `outcome`, `mbps`, `resumed` and connection type); still to do: test on throttled and real mobile networks
- [x] Composer: shared caption/title, per-platform overrides, character counters, account selection, pre-publish warnings (YouTube and TikTok in one post; one TikTok account per post; the design's "Recent hashtags" row is not built yet)
- [x] Publishing engine: states, backoff retries, idempotency, readable errors, store post URL/ID, plus Retry for a failed account on Posts and post detail

### 5. TikTok (sandbox)
- [ ] Register the TikTok developer account and create the app named **Vywal**
- [x] TikTok OAuth and adapter; composer disclosure UI per `docs/TIKTOK.md` (works in mock mode; the sandbox run is still to do, see `docs/TIKTOK.md`)
- [x] Metrics job for both platforms. Snapshots are taken at 1 h, 6 h, 1, 3, 7, 14 and 30 days after a post goes live, plus Refresh at most every 15 min. Posts list, post detail and Stats screens. TikTok has counts for public posts only (`video.list`), so it shows none until the audit.

### 6. Launch readiness
- [ ] Privacy policy and terms on the live site, visible without opening a menu (pages written to match what Vywal stores, with the Google, YouTube and TikTok disclosures, linked in the footer of the landing and legal pages and on log in; contact email set in `apps/web/src/lib/site.ts`; still needs a legal check)
- [x] Account and data deletion flow (Settings > Delete account: revokes YouTube and TikTok access, deletes the workspace, its videos, posts and stats, and the video files; in a shared workspace the user only leaves)
- [ ] Sentry, security review (token encryption, isolation tests, permissions). Sentry is wired into the web app (browser and server) and the worker, with every event scrubbed; it needs a Sentry project and the DSNs set. First security review done (docs/SECURITY.md): headers, request size caps, GCM tag length and default-deny workspace scoping fixed; follow-ups listed there
- [ ] Mobile responsive and accessibility pass
- [ ] Record the TikTok sandbox demo video, then submit for review (and the YouTube audit)
- [ ] End-to-end test: upload, publish to both, see stats

## Billing

Plans, prices and limits live in one place, `packages/shared/src/plans.ts` (Free ₦0, Creator ₦5,000, Manager ₦14,000 a month; a ₦1,500 credit pack of 10 posts that never expire). The web app and the worker both read limits from it.

- A **post** is one video published to any number of accounts: we count Posts, not PostTargets.
- **Usage** is counted live from the `posts` table per calendar month in Lagos time (UTC+1); there is no usage table to keep in sync. `posts.paid_with_credit` marks posts a credit paid for; they don't count towards the month's allowance.
- **Order:** the monthly allowance first, then credits. A credit is spent when the post is created, in the same transaction, with the workspace row locked so two quick publishes can't both take the last post.
- **Checked on the server only:** create-post (`apps/web/src/lib/posts.ts`) and the publish job (`apps/worker/src/jobs/publish.ts`, judged as of when the post was made, so a retry is never charged again). Over the limit, create-post returns 402 `PLAN_LIMIT` and the composer shows "Upgrade or buy credits".
- Only the monthly post limit is enforced. Connected accounts, workspaces, seats and stats history are set in `plans.ts` but not checked yet.

Steps:
- [x] **Closed beta:** free for everyone, `BILLING_ENABLED=false`. Plans and usage show (sidebar meter, `/app/billing`); nothing is blocked and no credit is spent. Buy buttons say "Coming soon".
- [ ] **Paystack and limits:** Paystack checkout for plans and credit packs (NGN, then USD), webhook sets `Workspace.plan` and adds credits, then `BILLING_ENABLED=true` on web and worker.
- [ ] **Annual plans and teams:** yearly prices, team invites and seats, the account and workspace limits enforced.

## Later (Phase 2 and 3)

Phase 2: Instagram, scheduling, FFmpeg trim/crop, notifications, Paystack billing, analytics dashboard, Meta app review, email/password auth, workspace switcher and invites. Phase 3: more adapters, client reports, captions and text overlays, reliability pass against the 95% publish success target. Details in `docs/TECH_DOC.md` section 2.

## Things to watch

- Approvals (YouTube audit, TikTok review) are the long pole and can't be sped up. Both need a live site on the real domain, so register the domain and put up the legal pages early.
- Build against sandbox or private-upload mode and don't wait on approvals.
- TikTok is new to us; keep the spike small and don't polish UI before the publish path works.
- One person means no second reviewer: keep PRs small, self-review the diff, and let CI catch the rest.
- Uploads: a creator's phone video can be over 100 MB, so the cap is 200 MB. Compression in the browser is a later feature.
- No money yet: build in mock mode (`STORAGE_DRIVER=local`, `PLATFORM_DRIVER=mock`) and do the paid or approval-gated setup later. See `docs/NO_COST_MODE.md`.
- Free-tier limits: the worker sleeps after about 15 minutes (cron pings it), Supabase free pauses on inactivity, Vercel Hobby is non-commercial.
