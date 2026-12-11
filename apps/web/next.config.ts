import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// The monorepo keeps one .env at the repo root (see .env.example), but Next only reads
// apps/web/.env. Load the root file too; values already set (by the host or apps/web/.env) win.
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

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
