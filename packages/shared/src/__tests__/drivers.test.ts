import { describe, expect, it } from "vitest";
import { assertDriversAllowed, mockModeInfo, platformDriver, storageDriver } from "../server/drivers";

describe("driver settings", () => {
  it("default to the real services", () => {
    expect(storageDriver({})).toBe("r2");
    expect(platformDriver({})).toBe("real");
    expect(mockModeInfo({}).active).toBe(false);
  });

  it("read local and mock, and report mock mode", () => {
    const env = { STORAGE_DRIVER: "local", PLATFORM_DRIVER: "mock" };
    expect(mockModeInfo(env)).toEqual({ storage: "local", platforms: "mock", active: true });
  });

  it("reject unknown values", () => {
    expect(() => storageDriver({ STORAGE_DRIVER: "s3" })).toThrow(/must be one of/);
    expect(() => platformDriver({ PLATFORM_DRIVER: "fake" })).toThrow(/must be one of/);
  });

  it("refuse either mock in production", () => {
    const prod = { NODE_ENV: "production" };
    expect(() => assertDriversAllowed({ ...prod, STORAGE_DRIVER: "local" })).toThrow(/STORAGE_DRIVER=local/);
    expect(() => assertDriversAllowed({ ...prod, PLATFORM_DRIVER: "mock" })).toThrow(/PLATFORM_DRIVER=mock/);
    expect(() => assertDriversAllowed(prod)).not.toThrow();
    expect(() => assertDriversAllowed({ STORAGE_DRIVER: "local", PLATFORM_DRIVER: "mock" })).not.toThrow();
  });
});
