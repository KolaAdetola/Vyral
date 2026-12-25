import { describe, expect, it } from "vitest";
import { isCommonPassword, logInSchema, newPasswordSchema, PASSWORD_MIN, signUpSchema } from "../index";

describe("isCommonPassword", () => {
  it("catches listed passwords in any case, and trivial patterns", () => {
    for (const p of ["Password123", "QWERTYUIOP", "1234567890", "aaaaaaaaaaaa", "3456789012", "abcdefghijkl", " vywal12345 "]) {
      expect(isCommonPassword(p), p).toBe(true);
    }
  });
  it("lets ordinary passphrases through", () => {
    for (const p of ["correct horse battery", "Lagos rain at 6pm", "my-cat-eats-jollof"]) expect(isCommonPassword(p), p).toBe(false);
  });
});

describe("password schemas", () => {
  it(`needs at least ${PASSWORD_MIN} characters and at most 128`, () => {
    expect(newPasswordSchema.safeParse("a".repeat(9) + "Z").success).toBe(true);
    expect(newPasswordSchema.safeParse("short pw!").success).toBe(false);
    expect(newPasswordSchema.safeParse("x".repeat(64) + "y".repeat(65)).success).toBe(false);
  });
  it("sign-up trims and lowercases the email", () => {
    const r = signUpSchema.parse({ name: " Ada ", email: " Ada@Example.COM ", password: "correct horse battery" });
    expect(r).toEqual({ name: "Ada", email: "ada@example.com", password: "correct horse battery" });
  });
  it("log in doesn't apply the new-password rules, so older passwords still work", () => {
    expect(logInSchema.safeParse({ email: "ada@example.com", password: "1234567890" }).success).toBe(true);
    expect(logInSchema.safeParse({ email: "ada@example.com", password: "" }).success).toBe(false);
  });
});
