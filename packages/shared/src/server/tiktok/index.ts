/**
 * getTikTokApi(): the real driver, or the mock with PLATFORM_DRIVER=mock (refused in production).
 * Switching mock -> real is env only (docs/TIKTOK.md).
 */
import { assertDriversAllowed, platformDriver } from "../drivers";
import type { TikTokApi } from "./api";
import { createMockTikTokApi } from "./mock";
import { createRealTikTokApi, type TikTokRealConfig } from "./real";

export * from "./api";
export * from "./chunks";
export * from "./errors";
export * from "./pkce";
export * from "./mock";
export * from "./real";

type Env = Record<string, string | undefined>;

export function tikTokConfigFromEnv(env: Env = process.env): TikTokRealConfig {
  const clientKey = env.TIKTOK_CLIENT_KEY?.trim();
  const clientSecret = env.TIKTOK_CLIENT_SECRET?.trim();
  const redirectUri = env.TIKTOK_REDIRECT_URI?.trim();
  const missing = [
    !clientKey && "TIKTOK_CLIENT_KEY",
    !clientSecret && "TIKTOK_CLIENT_SECRET",
    !redirectUri && "TIKTOK_REDIRECT_URI",
  ].filter(Boolean);
  if (missing.length) throw new Error(`TikTok is not configured: set ${missing.join(", ")} (or PLATFORM_DRIVER=mock)`);
  if (!redirectUri!.startsWith("https://")) {
    throw new Error("TIKTOK_REDIRECT_URI must be an https URL registered in the TikTok app");
  }
  return { clientKey: clientKey!, clientSecret: clientSecret!, redirectUri: redirectUri!, usePkce: env.TIKTOK_USE_PKCE === "true" };
}

export function tikTokConfigured(env: Env = process.env): boolean {
  if (platformDriver(env) === "mock") return true;
  try {
    tikTokConfigFromEnv(env);
    return true;
  } catch {
    return false;
  }
}

let mockSingleton: TikTokApi | undefined;

export function getTikTokApi(env: Env = process.env): TikTokApi {
  assertDriversAllowed(env);
  if (platformDriver(env) === "mock") return (mockSingleton ??= createMockTikTokApi());
  return createRealTikTokApi(tikTokConfigFromEnv(env));
}
