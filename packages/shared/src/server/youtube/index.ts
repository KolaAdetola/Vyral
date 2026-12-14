/**
 * getYouTubeApi(): the real connect driver, or the mock with PLATFORM_DRIVER=mock (refused in
 * production). Switching mock -> real is env only (docs/YOUTUBE.md).
 */
import { assertDriversAllowed, platformDriver } from "../drivers";
import type { YouTubeConnectApi } from "./api";
import { createMockYouTubeApi } from "./mock";
import { createRealYouTubeApi, type YouTubeRealConfig } from "./real";

export * from "./api";
export * from "./errors";
export * from "./mock";
export * from "./real";

type Env = Record<string, string | undefined>;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

export function youTubeConfigFromEnv(env: Env = process.env): YouTubeRealConfig {
  const clientId = env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = env.YOUTUBE_CLIENT_SECRET?.trim();
  const redirectUri = env.YOUTUBE_REDIRECT_URI?.trim();
  const missing = [
    !clientId && "YOUTUBE_CLIENT_ID",
    !clientSecret && "YOUTUBE_CLIENT_SECRET",
    !redirectUri && "YOUTUBE_REDIRECT_URI",
  ].filter(Boolean);
  if (missing.length) throw new Error(`YouTube is not configured: set ${missing.join(", ")} (or PLATFORM_DRIVER=mock)`);
  let url: URL;
  try {
    url = new URL(redirectUri!);
  } catch {
    throw new Error("YOUTUBE_REDIRECT_URI must be a full URL");
  }
  // Google allows plain http only for localhost.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error("YOUTUBE_REDIRECT_URI must be https (http is allowed only for localhost)");
  }
  return { clientId: clientId!, clientSecret: clientSecret!, redirectUri: redirectUri! };
}

let mockSingleton: YouTubeConnectApi | undefined;

export function getYouTubeApi(env: Env = process.env): YouTubeConnectApi {
  assertDriversAllowed(env);
  if (platformDriver(env) === "mock") return (mockSingleton ??= createMockYouTubeApi());
  return createRealYouTubeApi(youTubeConfigFromEnv(env));
}
