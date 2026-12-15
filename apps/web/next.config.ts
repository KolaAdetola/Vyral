import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

// The monorepo keeps one .env at the repo root (see .env.example). The dev/build/start scripts load
// it in scripts/next.mjs BEFORE Next starts. Loading it from here doesn't
// work: Next's dev server snapshots process.env first and resets to that snapshot, dropping
// anything added during config load. Values already set (host secrets, apps/web/.env) still win.

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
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

/**
 * Sentry's build step only uploads source maps (so stack traces show real file names), and only
 * when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set on the build host. Without them the
 * build is unchanged and Sentry still reports errors, with minified stack traces.
 */
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: { disable: !uploadSourceMaps, deleteSourcemapsAfterUpload: true },
});
