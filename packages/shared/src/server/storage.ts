/** Picks the storage driver from STORAGE_DRIVER (docs/NO_COST_MODE.md). Server-only. */
import { assertDriversAllowed, storageDriver } from "./drivers";
import { createLocalStorageFromEnv, type LocalStorage } from "./local-storage";
import type { ObjectStorage } from "./object-storage";
import { createR2StorageFromEnv } from "./r2";

let cached: ObjectStorage | undefined;

/** The configured storage driver. Throws on an unknown driver or a local driver in production. */
export function getStorage(): ObjectStorage {
  if (cached) return cached;
  assertDriversAllowed();
  cached = storageDriver() === "local" ? createLocalStorageFromEnv() : createR2StorageFromEnv();
  return cached;
}

/** The local driver, or null when storage is R2 or we're in production. For /api/dev-storage. */
export function getLocalStorage(): LocalStorage | null {
  if (process.env.NODE_ENV === "production" || storageDriver() !== "local") return null;
  return getStorage() as LocalStorage;
}
