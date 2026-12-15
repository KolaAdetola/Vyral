import { describe, expect, it } from "vitest";
import { contactEmail } from "../site";

describe("contactEmail", () => {
  it("returns a valid address, trimmed", () => {
    expect(contactEmail({ CONTACT_EMAIL: " hello@vywal.app " })).toBe("hello@vywal.app");
  });
  it("is null when unset or not an email", () => {
    expect(contactEmail({})).toBeNull();
    expect(contactEmail({ CONTACT_EMAIL: "" })).toBeNull();
    expect(contactEmail({ CONTACT_EMAIL: "not an email" })).toBeNull();
  });
});
