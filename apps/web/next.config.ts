import type { NextConfig } from "next";

// The monorepo keeps one .env at the repo root (see .env.example). The dev/build/start scripts load
// it in scripts/next.mjs BEFORE Next starts. Loading it from here doesn't
// work: Next's dev server snapshots process.env first and resets to that snapshot, dropping
// anything added during config load. Values already set (host secrets, apps/web/.env) still win.

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // pg-boss uses Node's pg driver; load it with Node's require instead of bundling it.
  serverExternalPackages: ["pg-boss"],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
