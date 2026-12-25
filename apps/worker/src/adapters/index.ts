/** Builds the adapter registry from PLATFORM_DRIVER (docs/NO_COST_MODE.md). */
import type { AdapterRegistry } from "@vywal/shared";
import { assertDriversAllowed, getTikTokApi, platformDriver, tikTokConfigured } from "@vywal/shared/server";
import { createMockAdapter, type MockAdapterOptions } from "./mock";
import { TikTokAdapter, type TikTokPlanLog } from "./tiktok";
import { createTikTokMockAdapter } from "./tiktok.mock";
import { YouTubeAdapter } from "./youtube";

type Env = Record<string, string | undefined>;

export function createAdapters(
  env: Env = process.env,
  mockOptions?: MockAdapterOptions & { stageMs?: number },
  log: (msg: string) => void = () => {},
  info: TikTokPlanLog = () => {},
): AdapterRegistry {
  assertDriversAllowed(env);
  if (platformDriver(env) === "mock") {
    return {
      YOUTUBE: createMockAdapter("YOUTUBE", mockOptions),
      TIKTOK: createTikTokMockAdapter(mockOptions),
    };
  }
  // Real: register every platform whose credentials are set.
  const registry: AdapterRegistry = {};
  if (env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET) {
    registry.YOUTUBE = new YouTubeAdapter({
      clientId: env.YOUTUBE_CLIENT_ID,
      clientSecret: env.YOUTUBE_CLIENT_SECRET,
      auditPassed: env.YOUTUBE_AUDIT_PASSED === "true",
    });
  } else {
    log("YouTube not configured (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET): YouTube jobs will fail");
  }
  if (tikTokConfigured(env)) {
    registry.TIKTOK = new TikTokAdapter({ api: getTikTokApi(env), log: info });
  } else {
    log("TikTok not configured (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI): TikTok jobs will fail");
  }
  if (Object.keys(registry).length === 0) {
    throw new Error(
      "No platform is configured: set YOUTUBE_CLIENT_ID/YOUTUBE_CLIENT_SECRET or the TIKTOK_* variables, or PLATFORM_DRIVER=mock",
    );
  }
  return registry;
}
