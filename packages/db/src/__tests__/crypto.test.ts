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

  it("rejects a shortened auth tag or IV, even when the shortened tag would check out", () => {
    const [v, iv, tag, ct] = encryptToken("token", KEY).split(":");
    // A 4-byte prefix of the real tag is what a forger would aim for if short tags were accepted.
    const shortTag = Buffer.from(tag!, "base64").subarray(0, 4).toString("base64");
    expect(() => decryptToken([v, iv, shortTag, ct].join(":"), KEY)).toThrow(/unknown format/);
    const shortIv = Buffer.from(iv!, "base64").subarray(0, 8).toString("base64");
    expect(() => decryptToken([v, shortIv, tag, ct].join(":"), KEY)).toThrow(/unknown format/);
  });

  it("still reads tokens written before the tag length was pinned", () => {
    // Written by the previous encryptToken (no authTagLength option): stored rows keep working.
    const key = Buffer.alloc(32, 7).toString("base64");
    const stored = "v1:LRaPWpuoizM3V/uL:7k6N1K9MDyuODk4jiai7Bw==:f9jcXV2oC9JgkhJHsw==";
    expect(decryptToken(stored, key)).toBe("refresh-token");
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
