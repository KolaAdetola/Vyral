# Security review

First review: December 2026, before the closed beta (PHASES.md step 6). It covers the whole app as merged to `main`: web routes and server actions, the worker, `packages/db` and `packages/shared`. Re-check the "For every new route" list on each PR.

## What was checked

| Area | Result |
| --- | --- |
| **Token encryption** (rule 2) | AES-256-GCM with a random 12-byte IV per token; the key comes only from `TOKEN_ENCRYPTION_KEY`. Fixed: decryption now refuses tags shorter than 16 bytes. |
| **Tokens in logs and errors** | Every log line carries ids and error codes only. Platform errors shown to users are fixed sentences, never response bodies. Unexpected errors become "Something went wrong…". Sentry events are scrubbed (`packages/shared/src/telemetry.ts`). |
| **Workspace isolation** (rule 1) | No route or job uses the bare `prisma` client on a tenant table, and there is no raw SQL. Every lookup by id goes through `workspaceDb`, so another workspace's id gives 404. Post creation looks up the video and each account inside the workspace before linking them. Fixed: `workspaceDb` now refuses operations it can't scope. |
| **Sign-in** | Google (verified email) or email and password. Passwords: argon2id, at least 10 characters, common ones refused, never logged. A password account can't log in until its email is verified; connect and publish also check it on the server. Log in, sign up, reset and resend are rate limited by IP and by email (hashed counters in Postgres), and the answers never reveal whether an email has an account. Verify (24 h) and reset (1 h) links are single use and stored as SHA-256 only. Google sign-in takes over an unverified password account with the same email and clears its password, so nobody can pre-register someone else's address. Dev sign-in needs `AUTH_DEV_LOGIN=true` and is off when `NODE_ENV=production`. Sessions are JWTs, but each request re-reads membership from the database, so removing someone takes effect at once. A password reset does not end other sessions yet (they last until the JWT expires). |
| **Roles** | Uploading, posting, retrying, deleting videos and connecting or disconnecting accounts need EDITOR. Viewers can read and refresh stats (once per 15 minutes per post). |
| **OAuth connect** (rule 3) | Sign-in and YouTube connect use separate Google clients and scopes. `state` is stored hashed, single use, expires in 10 minutes, and is tied to the browser (HttpOnly cookie), user, workspace and platform. PKCE verifiers are stored encrypted. The mock consent pages only return to our own callback and are off in production. |
| **Uploads** (rule 6) | The server never handles video bytes. Storage keys are built on the server (`ws/<workspaceId>/…`). Signed links last 15 minutes. On completion the server checks the parts, the size and the type itself. Thumbnails are capped at 200 KB and must be JPEG. |
| **Request size** | Fixed: every JSON route now reads at most 64 KB before parsing. |
| **Test-only routes** | `/api/spike/*`, `/api/dev-storage/*` and `/mock/*` return 404 unless switched on, and always in production. |
| **Headers** | Fixed: added on every response. Nothing may frame Vywal (clickjacking on Delete account, Disconnect or Publish). Also nosniff, a same-origin referrer, HTTPS only, no camera or microphone, no `x-powered-by`. |
| **Secrets in the repo** (rule 10) | Only `.env.example` is tracked, and no `.env` file was ever committed. A search of the full git history for Google, AWS and Stripe keys, private keys and Supabase connection strings found only the fake token in the Sentry scrubbing test. |
| **Dependencies** | `pnpm audit --prod`: 3 high. See the follow-ups. |

## Fixed in this review

1. **Clickjacking:** added `frame-ancestors 'none'` and `X-Frame-Options: DENY`, plus the other headers above (`apps/web/src/lib/security-headers.ts`).
2. **Unbounded request bodies:** `readJson()` in `apps/web/src/lib/http.ts` caps JSON bodies at 64 KB and answers 413 above that. Covers posts, video upload start, part signing, completion and the spike routes.
3. **Short GCM tags:** `decryptToken` pins a 16-byte tag and a 12-byte IV. Tokens already stored still decrypt (tested with a token written by the old code).
4. **Default-deny scoping:** `scopeToWorkspace()` in `packages/db/src/index.ts` scopes every known Prisma operation (now including `createManyAndReturn` and `updateManyAndReturn`) and throws for anything else, instead of running it unscoped.

## Follow-ups, most important first

1. **Same-workspace foreign keys.** Foreign keys reference `id` only, so the database itself would accept a post in workspace A pointing at B's video. The app checks this today. Composite keys (`(videoId, workspaceId)` → `videos(id, workspace_id)`, the same for accounts, posts and targets) would make the database refuse it too. Needs a migration and a real-database test.
2. **Zod 4.** GHSA-mrhx-c7xc-m3w5 (memory use on oversized arrays) is fixed only in zod 4.6.6+. There is no zod 3 fix. The 64 KB cap above limits the risk. Moving to zod 4 changes some schema APIs, so do it as its own PR.
3. **Rate limits before the beta opens up.** Nothing limits how many uploads a signed-in user can start. Each is capped at 200 MB, but many could cost R2 storage. Add a per-workspace limit on upload starts, and on posts while `BILLING_ENABLED=false`.
4. **Prisma CLI advisories.** `effect` and `deepmerge-ts` come in through the Prisma CLI's config loader at build time, not the runtime client. They are fixed by moving to Prisma 7.
5. **Script CSP.** A full `script-src` policy needs per-request nonces, which turns off static rendering in Next. Revisit once the pages are stable.
6. **Key rotation.** The `v1:` prefix allows a new key or scheme, but there is no rotation script yet. Write one before the first rotation, or if the key may have leaked.

## For every new route

- `getApiContext()` first, then `hasRole()` for anything that changes data.
- Tenant tables only through `workspaceDb(ctx.workspaceId)`, never bare `prisma` or raw SQL.
- Read the body with `readJson()` (or `readLimited()` for binary), then validate with the shared Zod schema.
- Look up every id from the request inside the workspace before linking to it.
- Log ids and error codes only. Return fixed messages, never platform bodies.
- Add an isolation test: a user in workspace B can't read or change workspace A's rows.
