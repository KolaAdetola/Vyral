# No-cost mock mode

Goal: keep building Vywal with no card and no paid account. Everything that needs Cloudflare R2, the YouTube API or TikTok runs against local stand-ins, chosen by two settings in `.env`. The real services get switched on later, one at a time, with no code changes (see the setup checklist: "Vywal setup checklist (when funds allow)").

## What costs money, and what does not

| Item | Needs a card? | In mock mode |
| --- | --- | --- |
| Supabase (Postgres, pg-boss queue) | No | Use the free tier, or local Postgres with Docker |
| Google sign-in (Auth.js) | No | Free OAuth client in Google Cloud, no billing |
| YouTube API | No | `PLATFORM_DRIVER=mock` until the OAuth client exists |
| TikTok sandbox | No | `PLATFORM_DRIVER=mock` until the app is registered |
| Cloudflare R2 | Yes (as far as we know) | `STORAGE_DRIVER=local` stores files on disk |
| Domain, paid hosting | Yes | Not needed to build. Needed before platform reviews |

## Settings

```
STORAGE_DRIVER=local        # local | r2
PLATFORM_DRIVER=mock        # mock | real
LOCAL_STORAGE_DIR=.data     # git-ignored
STORAGE_SIGNING_SECRET=     # any random string, local driver only
APP_URL=http://localhost:3000
```

Both drivers must refuse to start when `NODE_ENV=production`, so a mock can never reach real users. Show a visible "MOCK MODE" banner in the web app whenever either is on.

## Storage driver

One `ObjectStorage` interface (server-side, in `@vywal/shared/server` next to `presignGet`), two implementations:

- `createMultipart`, `signPart`, `completeMultipart`, `abortMultipart`
- `signGet` (short-lived read URL), `getStream`, `delete`
- **r2:** the S3 client against the R2 endpoint (what exists today).
- **local:** parts are written under `LOCAL_STORAGE_DIR/uploads/<uploadId>/<part>`, and `completeMultipart` joins them in part order into `LOCAL_STORAGE_DIR/objects/<key>`. "Signed" URLs point at a dev-only web route, `/api/dev-storage/...`, protected by an HMAC token with an expiry (`STORAGE_SIGNING_SECRET`). The route returns 404 in production. Part ETags are the SHA-256 of the part, so the real browser flow (Uppy, parts, ETag, complete) runs unchanged.

## Platform adapters

`PLATFORM_DRIVER=mock` registers a mock `PlatformAdapter` for YOUTUBE and TIKTOK in the worker:

- `publish` returns `externalPostId = "mock_" + idempotencyKey` and a placeholder URL. It never reads the video.
- `fetchMetrics` returns numbers that grow on each call, so charts have data.
- `refreshToken` returns a fake token.
- `validate` and `getCreatorInfo` return realistic values, including TikTok's privacy options, so the composer rules can be built and tested.
- Failures are triggered from the caption, so every error path can be tried by hand: `[fail:auth]`, `[fail:rate]`, `[fail:media]`, `[fail:down]` (throw the matching `PlatformError`), and `[slow]` (waits 5 seconds).

The seed script creates a mock-connected YOUTUBE and TIKTOK account in `seed_ws_a` with fake tokens run through `encryptToken`, so nothing needs `connect:youtube`.

## Queues and the database

In mock mode (`PLATFORM_DRIVER=mock` or `STORAGE_DRIVER=local`) the web app and the worker use their own queues: `mock.publish-target`, `mock.fetch-metrics` and `mock.refresh-tokens`. A mock worker therefore never takes a live job, even when `DIRECT_URL` points at the live database, and the real worker never takes a job queued by a mock web app. The worker's MOCK MODE startup log names the queue it listens on.

This protects the queue, not the data: a mock web app pointed at the live database still writes mock accounts and mock posts into the real workspaces it is used in. Point local development at its own database (a separate Supabase project, or local Postgres).

Why: in December 2026 a local mock worker on the live database took two live publish jobs and saved fake `mock_` results on real YouTube and TikTok posts.

## Tests

- Local storage: a multipart round trip with parts out of order, abort cleanup, expired and tampered tokens.
- Mock adapter: each failure tag maps to the right `PlatformError` type, and a retryable failure goes through `handlePublish` back to QUEUED, then PUBLISHED.
- The existing publish and isolation tests keep passing.

## What this unlocks

Steps 2, 4 and 5 of `docs/PHASES.md` can be built now: auth, app shell, workspace isolation tests, resumable upload, composer, TikTok disclosure UI and the publishing engine. Switching to real services later is a change of settings, followed by the real-service checks in the setup checklist.
