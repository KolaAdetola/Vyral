import { describe, expect, it, vi } from "vitest";

const signOut = vi.fn(async () => undefined);
vi.mock("@/lib/auth", () => ({ signOut }));

const { signOutAction } = await import("../sign-out");

describe("Log out", () => {
  it("calls the real Auth.js sign-out and goes to the log-in page", async () => {
    await signOutAction();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ redirectTo: "/login" });
  });
});
