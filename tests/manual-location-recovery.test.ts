import { describe, expect, it } from "vitest";
import { manualLocationSnapshot, sameLocationEvidence } from "../src/lib/manual-location-recovery";
import type { IndependentLocation } from "../src/lib/independent-location";

describe("manual location recovery", () => {
  it("preserves an independent copy of original location inputs", () => {
    const input = { name: "My hall", address: "12 Jalan Example", area: "Cheras", details: { floor: "2" }, pin: { lat: 3.1, lng: 101.7 } };
    const original = manualLocationSnapshot(input);
    input.address = "Provider address";
    input.details.floor = "3";
    input.pin.lat = 3.2;
    expect(original).toEqual({ name: "My hall", address: "12 Jalan Example", area: "Cheras", details: { floor: "2" }, pin: { lat: 3.1, lng: 101.7 } });
  });
  it("only permits exact source evidence replacement", () => {
    const loc: IndependentLocation = { provider: "geoapify", attribution: "OSM", license: "ODbL", lat: 3.1, lng: 101.7, address: "12 Jalan Example", area: "Cheras", name: "Hall", city: "Kuala Lumpur", state: "Kuala Lumpur", postcode: "56000" };
    expect(sameLocationEvidence(loc, { ...loc })).toBe(true);
    for (const patch of [{ lat: 3.2 }, { address: "Another street" }, { license: "Other" }, { attribution: "Other" }, { postcode: "57000" }])
      expect(sameLocationEvidence(loc, { ...loc, ...patch })).toBe(false);
  });
});
