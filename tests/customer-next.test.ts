import { describe, expect, it } from "vitest";
import { customerNext, safePath } from "../src/lib/safe-path";

describe("customer authentication destinations", () => {
  it("defaults to the homepage when no safe explicit destination exists", () => {
    for (const next of [null, undefined, "", "//elsewhere.test", "/%5Celsewhere.test", "/%09/elsewhere.test"]) {
      expect(customerNext(next)).toBe("/");
    }
  });
  it("preserves a safe explicit destination, including booking queries and fragments", () => {
    for (const next of ["/account", "/account#people", "/venue/1?date=2030-05-01", "/games?game=4", "/my-booking#top"]) {
      expect(customerNext(next)).toBe(next);
    }
  });
  it("does not change the existing profile and phone fallback", () => {
    expect(safePath(null)).toBe("/account");
    expect(safePath("//elsewhere.test")).toBe("/account");
  });
});
