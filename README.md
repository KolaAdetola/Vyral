# Vywal

Upload a video once, publish it to YouTube and TikTok (Instagram next), and track performance in one place. Built Nigeria-first: mobile friendly, NGN and USD.

- Reference: [docs/TECH_DOC.md](docs/TECH_DOC.md)
- Plan and scope cuts: [docs/PHASES.md](docs/PHASES.md)
- TikTok approval and UI rules: [docs/TIKTOK.md](docs/TIKTOK.md)
- Working with Claude Code: [CLAUDE.md](CLAUDE.md)

## Monorepo structure

- `apps/web` - Next.js web application.
- `apps/worker` - Node.js HTTP worker service (health endpoint now; publishing jobs next).
- `packages/shared` - Types, Zod schemas, platform adapter and queue interfaces.
- `packages/db` - Prisma schema, seed data and the workspace-scoped client.

## Setup

Requires Node 20+ and pnpm 10 (`corepack enable`).

```powershell
pnpm install
copy .env.example .env      # fill in DATABASE_URL and DIRECT_URL from Supabase
pnpm db:generate
pnpm db:migrate             # first run creates the initial migration
pnpm db:seed
```

Run commands from the repository root:

```powershell
pnpm dev:web
pnpm dev:worker
pnpm lint && pnpm typecheck && pnpm test
```

For production, build each app with `pnpm --filter @vywal/web build` or
`pnpm --filter @vywal/worker build`, then start it with the matching
`pnpm --filter @vywal/web start` or `pnpm --filter @vywal/worker start`.
