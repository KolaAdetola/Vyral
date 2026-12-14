/**
 * Runs the Next CLI with the monorepo's root .env loaded first (`node scripts/next.mjs dev|build|start`).
 *
 * Why not next.config.ts: Next's dev server snapshots process.env before reading the config and
 * resets to that snapshot, so variables loaded there never reach the app. Why not
 * `node --env-file-if-exists`: Next forwards Node flags to its build workers via NODE_OPTIONS,
 * where Node rejects that flag. Loading here, before Next starts, avoids both.
 * Values already set (host secrets, apps/web/.env) win; the file is optional (absent on hosts).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const rootEnv = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

await import("next/dist/bin/next");
