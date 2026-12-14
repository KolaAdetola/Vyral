# Vywal

Web platform where creators and social media managers upload a video once, publish it to many platforms (YouTube and TikTok in the MVP, Instagram next), and track each post's performance in one place. Nigeria-first: it must work on mobile and slow connections, and take NGN and USD.

Kola is building solo until the MVP; Femi (co-founder) rejoins after. Full reference: `docs/TECH_DOC.md`. Current work and scope cuts: `docs/PHASES.md`. Brand name is **Vywal** (a play on "viral" said with an R-to-W swap); use it everywhere users or platforms can see it.

## Commands

```bash
pnpm install              # install everything
pnpm db:generate          # generate the Prisma client (run after any schema change)
pnpm db:migrate           # create + apply a migration in dev (needs DIRECT_URL)
pnpm db:seed              # load seed data (2 workspaces, 3 users)
pnpm dev:web              # Next.js app
pnpm dev:worker           # worker with /health
pnpm lint && pnpm typecheck && pnpm test    # run all three before every PR (CI runs them with --frozen-lockfile)
```

## Layout

```
apps/web/          Next.js app (UI + API route handlers / server actions)
apps/worker/       Node service: publishing, metrics, later FFmpeg
packages/db/       Prisma schema, migrations, client, workspaceDb() helper
packages/shared/   Types, Zod schemas, platform adapter interface, queue interface, limits
```

`packages/db` and `packages/shared` are imported by BOTH apps so web and worker can never disagree on types or schema. Put shared logic there, not in an app.

## Stack

TypeScript everywhere. Next.js + Tailwind + shadcn/ui. PostgreSQL on Supabase via Prisma. pg-boss for the queue (Postgres, no Redis). Cloudflare R2 for video storage. Auth.js (credentials + Google sign-in). Paystack for billing (Phase 2). FFmpeg in the worker (Phase 2). Sentry for errors. Vercel (web) + free Render web service (worker).

## Rules that must never be broken

1. **Workspace isolation.** Every tenant table has `workspaceId` and every query is scoped by it. In API routes and the worker use `workspaceDb(workspaceId)` from `@vywal/db` for tenant models, not the bare `prisma` client. Raw SQL bypasses it, so avoid raw SQL on tenant tables. Any change touching tenant data needs a workspace-isolation test (user in workspace A cannot read or write workspace B).
2. **Never log or return tokens.** OAuth tokens are stored encrypted (`encryptedAccessToken`, `encryptedRefreshToken`); the key is `TOKEN_ENCRYPTION_KEY` from env. Never log tokens or full platform request/response bodies. Decrypt only at the moment of the platform call.
3. **Two separate Google flows.** Google _sign-in_ (Auth.js identity, stored in `AuthAccount`) is completely separate from the _YouTube OAuth connection_ (publishing permission, stored in `SocialAccount`). Different scopes. Never mix them.
4. **Adapters throw `PlatformError`.** Every platform implements `PlatformAdapter` from `@vywal/shared`. Map every platform error to `AUTH_EXPIRED | RATE_LIMITED | INVALID_MEDIA | PLATFORM_DOWN | UNKNOWN`. Transient errors retry with backoff; auth and media errors fail fast with a readable message.
5. **One queue job per post target.** One platform failing must never block the others. Use `idempotencyKey` so a retry can never double-post. Job states map onto `PostTarget.status` (QUEUED, POSTING, PUBLISHED, FAILED).
6. **Upload direct to R2.** The browser uploads straight to R2 as a resumable multipart upload (the API creates the upload and signs each part; 8 MB parts, 3 in parallel, per-part retry). The server never handles video bytes, and the worker streams from R2 and never buffers a whole video. Validate on the client first, then again on the server (MP4/MOV, max 60s, max 200 MB). The bucket is private; use short-lived signed URLs.
7. **Validate with the shared Zod schemas** on both client and server (`packages/shared/src/schemas.ts`). Never trust client input.
8. **Queue behind an interface.** Use the `Queue` interface in `@vywal/shared` so pg-boss can be swapped for BullMQ later. pg-boss connects through `DIRECT_URL` (port 5432), never the transaction pooler.
9. **Metrics are snapshots.** Insert new `Metric` rows over time. Never overwrite a number.
10. **Secrets never go in the repo.** Use `.env` locally (git-ignored; copy from `.env.example`) and each host's secret manager otherwise.

## YouTube

Read `docs/YOUTUBE.md` before touching YouTube code. YouTube connect uses its own OAuth client and YouTube scopes only, never the sign-in client.

## TikTok rules (read `docs/TIKTOK.md` before touching TikTok code)

Unaudited TikTok apps can only post `SELF_ONLY` (private), max 5 users per 24h. Build and demo in sandbox. The composer UI must follow TikTok's content sharing guidelines: show creator nickname, privacy dropdown with NO default, comment/duet/stitch unchecked by default, commercial-content toggle off by default, music-usage consent before the publish button, a preview, no watermarks, nothing sent to TikTok before explicit consent. `tiktokOptionsSchema` already encodes these; keep it in sync with the UI. YouTube comes first; TikTok after.

## Git workflow

- `main` is protected. Nobody pushes to it directly.
- Short-lived branches named by area: `feat/youtube-oauth`, `fix/token-refresh`, `chore/ci`.
- While building solo, self-review every PR diff before merging. Once Femi rejoins, every PR needs one review from the other dev. Keep PRs small.
- CI runs install, lint, typecheck, test on every PR. Merge to `main` auto-deploys staging. Production is a manual promote or tag.
- Prisma migrations are committed and run on deploy. Never edit the production database by hand. Never edit a migration that has been merged; add a new one.
- A migration that creates a table in `public` must also run `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` on it, with no policies. Supabase's Data API exposes `public` to anyone with the publishable key; Prisma connects as the owner, so the app is unaffected (see `20261214200000_enable_rls`).
- Commit messages: imperative, short, scoped (`feat(worker): add publish job handler`).

## Working with Claude Code in this repo

- Start non-trivial work in plan mode and check the plan against the rules above.
- Phase 0 blocks everything: nobody starts Phase 1 features until the schema and adapter interface are merged.
- Spike first: prove the riskiest path (upload to R2, queue job, post to YouTube) before polishing UI.
- Solo MVP: keep scope lean (see `docs/PHASES.md`). Build the app shell and a small shadcn/ui component set once, then reuse it instead of inventing new primitives.
- `apps/web` runs Next.js 16 with breaking changes: read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before writing Next code.
- The app name for platform registrations (Google consent screen, TikTok app, domain) must be **Vywal** and consistent everywhere; TikTok checks that the app name matches the website.
- Design reference: before building any UI, read `design/README.md` and open the matching screen in `design/source/` (`app.dc.html` is the main one). Match its layout, copy, spacing and tokens; say "Vywal" where it says "Vyral"; where the README lists TikTok conflicts, the TikTok rules win. Tokens live once in Tailwind 4 `@theme` in `apps/web/src/app/globals.css`, and components never hardcode hex values. Brand assets are in `assets/brand/`. Accent colour is steel blue `#82a8cd` on dark `#131517`.
- Tests: Vitest. Put tests next to the package they cover. Write the isolation test before the feature that needs it.
- If a requirement here conflicts with the code, stop and ask. Don't silently change a rule.
- Free-tier constraints are real: the worker sleeps after ~15 min idle (cron pings `/health`), Supabase free pauses on inactivity, Vercel Hobby is non-commercial. Don't add paid services without a cost trigger from `docs/TECH_DOC.md` section 13.
