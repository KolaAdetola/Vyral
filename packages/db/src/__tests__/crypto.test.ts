import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "../crypto";

const KEY = randomBytes(32).toString("base64");
const OTHER_KEY = randomBytes(32).toString("base64");

describe("token encryption", () => {
  it("round-trips", () => {
    const stored = encryptToken("ya29.secret-access-token", KEY);
    expect(decryptToken(stored, KEY)).toBe("ya29.secret-access-token");
  });

  it("never stores the plaintext and uses a fresh IV each time", () => {
    const a = encryptToken("ya29.secret-access-token", KEY);
    const b = encryptToken("ya29.secret-access-token", KEY);
    expect(a).not.toContain("secret");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
  });

  it("fails with the wrong key", () => {
    const stored = encryptToken("token", KEY);
    expect(() => decryptToken(stored, OTHER_KEY)).toThrow(/wrong key or tampered/);
  });

  it("fails when the ciphertext is tampered with", () => {
    const [v, iv, tag, ct] = encryptToken("token", KEY).split(":");
    const flipped = Buffer.from(ct!, "base64");
    flipped[0] = flipped[0]! ^ 0xff;
    expect(() => decryptToken([v, iv, tag, flipped.toString("base64")].join(":"), KEY)).toThrow();
  });

  it("rejects a key that is not 32 bytes, and unknown formats without echoing them", () => {
    expect(() => encryptToken("token", Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
    expect(() => decryptToken("FAKE_ENCRYPTED_ACCESS", KEY)).toThrow(/unknown format/);
    try {
      decryptToken("FAKE_ENCRYPTED_ACCESS", KEY);
    } catch (e) {
      expect((e as Error).message).not.toContain("FAKE_ENCRYPTED_ACCESS");
    }
  });
});
