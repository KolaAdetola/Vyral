/**
 * No-cost mock mode switches (docs/NO_COST_MODE.md). Server-only.
 *
 *   STORAGE_DRIVER  = r2 | local   (default r2)
 *   PLATFORM_DRIVER = real | mock  (default real)
 *
 * The defaults are the real services, so a missing setting can never put a mock in front of users.
 * Both mocks refuse to run when NODE_ENV=production.
 */
type Env = Record<string, string | undefined>;

export const STORAGE_DRIVERS = ["r2", "local"] as const;
export const PLATFORM_DRIVERS = ["real", "mock"] as const;
export type StorageDriver = (typeof STORAGE_DRIVERS)[number];
export type PlatformDriver = (typeof PLATFORM_DRIVERS)[number];

function pick<T extends string>(name: string, allowed: readonly T[], fallback: T, env: Env): T {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new Error(`${name} must be one of: ${allowed.join(", ")} (got "${raw}")`);
  }
  return raw as T;
}

export function storageDriver(env: Env = process.env): StorageDriver {
  return pick("STORAGE_DRIVER", STORAGE_DRIVERS, "r2", env);
}

export function platformDriver(env: Env = process.env): PlatformDriver {
  return pick("PLATFORM_DRIVER", PLATFORM_DRIVERS, "real", env);
}

export function isProduction(env: Env = process.env): boolean {
  return env.NODE_ENV === "production";
}

/** For the MOCK MODE banner and startup logs. */
export function mockModeInfo(env: Env = process.env) {
  const storage = storageDriver(env);
  const platforms = platformDriver(env);
  return { storage, platforms, active: storage === "local" || platforms === "mock" };
}

/** Throw if a mock driver is configured in production. Call at startup and before creating a driver. */
export function assertDriversAllowed(env: Env = process.env): void {
  if (!isProduction(env)) return;
  const { storage, platforms } = mockModeInfo(env);
  if (storage === "local") {
    throw new Error("STORAGE_DRIVER=local is for development only and refuses to run in production");
  }
  if (platforms === "mock") {
    throw new Error("PLATFORM_DRIVER=mock is for development only and refuses to run in production");
  }
}

/** ADMIN_EMAILS (comma separated, any case) as a set of lowercased addresses. Empty: nobody is an admin. */
export function adminEmails(env: Env = process.env): Set<string> {
  return new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes("@")),
  );
}
