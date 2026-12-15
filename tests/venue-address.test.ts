import { describe, expect, it } from "vitest";
import { displayVenueAddress, encodeAddressDetails, parseAddressDetails, storedAddressDetails } from "../src/lib/venue-address";
describe("optional structured venue address", () => {
  it("allows no additional components and leaves existing addresses unchanged", () => {
    expect(parseAddressDetails(undefined, "MY")).toBeNull();
    expect(parseAddressDetails({ building: " " }, "MY")).toBeNull();
    expect(displayVenueAddress("12 Jalan Example")).toBe("12 Jalan Example");
  });
  it("preserves leading zeroes and validates postcode for each install", () => {
    expect(parseAddressDetails({ postcode: "01000", unit: " #02-05 " }, "MY")).toEqual({ postcode: "01000", unit: "#02-05" });
    expect(parseAddressDetails({ postcode: "018956" }, "SG")).toEqual({ postcode: "018956" });
    expect(parseAddressDetails({ postcode: "018956" }, "MY")).toBeUndefined();
    expect(parseAddressDetails({ postcode: "01000" }, "SG")).toBeUndefined();
  });
  it("rejects unknown keys, wrong types, control characters and oversized fields", () => {
    for (const input of [{ latitude: 3 }, { unit: 5 }, { floor: "2\n3" }, { building: "x".repeat(101) }, []])
      expect(parseAddressDetails(input, "MY")).toBeUndefined();
  });
  it("does not repeat components already present in a free-text address", () => {
    expect(displayVenueAddress("12 Jalan Example, Kuala Lumpur, 50000", { city: "Kuala Lumpur", postcode: "50000", floor: "Level 2", unit: "#02-05" }))
      .toBe("#02-05, Level 2, 12 Jalan Example, Kuala Lumpur, 50000");
  });
  it("does not display old supplemental details after a move", () => {
    const raw = encodeAddressDetails({ unit: "#02-05" }, "12 Jalan Example", "Cheras");
    expect(storedAddressDetails(raw, "12 Jalan Example", "Cheras", "MY")).toEqual({ unit: "#02-05" });
    expect(storedAddressDetails(raw, "14 Jalan Example", "Cheras", "MY")).toBeNull();
    expect(storedAddressDetails(raw, "12 Jalan Example", "Ampang", "MY")).toBeNull();
    expect(storedAddressDetails("invalid json", "12 Jalan Example", "Cheras", "MY")).toBeNull();
  });
});
