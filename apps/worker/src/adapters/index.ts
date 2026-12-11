/** Builds the adapter registry from PLATFORM_DRIVER (docs/NO_COST_MODE.md). */
import type { AdapterRegistry } from "@vywal/shared";
import { assertDriversAllowed, platformDriver } from "@vywal/shared/server";
import { createMockAdapter, type MockAdapterOptions } from "./mock";
import { YouTubeAdapter } from "./youtube";

type Env = Record<string, string | undefined>;

function requireEnv(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set (needed for PLATFORM_DRIVER=real)`);
  return value;
}

export function createAdapters(env: Env = process.env, mockOptions?: MockAdapterOptions): AdapterRegistry {
  assertDriversAllowed(env);
  if (platformDriver(env) === "mock") {
    return {
      YOUTUBE: createMockAdapter("YOUTUBE", mockOptions),
      TIKTOK: createMockAdapter("TIKTOK", mockOptions),
    };
  }
  // TikTok's real adapter arrives in PHASES.md step 5.
  return {
    YOUTUBE: new YouTubeAdapter({
      clientId: requireEnv(env, "YOUTUBE_CLIENT_ID"),
      clientSecret: requireEnv(env, "YOUTUBE_CLIENT_SECRET"),
    }),
  };
}
