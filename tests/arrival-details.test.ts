import { describe, expect, it } from "vitest";
import { parseArrivalDetails, storedArrivalDetails } from "@/lib/arrival-details";
import { arrivalPinDirections, arrivalVenue } from "@/lib/venue-arrival";

describe("venue-authored arrival details", () => {
  it("normalises optional text and independent parking/entrance pins", () => {
    const details = parseArrivalDetails({ parkingName: " Basement B2 ", floor: "L3", parkingCharges: "RM2/hour", parkingPin: { lat: 3.1234567, lng: 101.6 }, entrancePin: { lat: 3.2, lng: 101.7 } });
    expect(details).toEqual({ parkingName: "Basement B2", parkingCharges: "RM2/hour", floor: "L3", parkingPin: { lat: 3.123457, lng: 101.6 }, entrancePin: { lat: 3.2, lng: 101.7 } });
    expect(storedArrivalDetails(JSON.stringify(details))).toEqual(details);
  });
  it("rejects unknown fields, oversized text, malformed or partial pins", () => {
    for (const bad of [{ doorCode: "1234" }, { landmarks: "a".repeat(501) }, { parkingPin: { lat: 3 } }, { entrancePin: { lat: 91, lng: 0 } }, { parkingPin: { lat: "3", lng: 101 } }])
      expect(parseArrivalDetails(bad)).toBeUndefined();
  });
  it("clears empty guidance and tolerates invalid historical storage", () => {
    expect(parseArrivalDetails({ parkingName: " ", entrancePin: null })).toBeNull();
    expect(storedArrivalDetails("not json")).toBeNull();
  });
  it("projects only venue-authored information and sends only the selected map destination", () => {
    const v = arrivalVenue({ address: "Court", lat: 3, lng: 101, amenities: [], arrivalDetails: { parkingPin: { lat: 3.1, lng: 101.1 } } });
    expect(v.arrivalDetails).toEqual({ parkingPin: { lat: 3.1, lng: 101.1 } });
    const url = new URL(arrivalPinDirections(v.arrivalDetails!.parkingPin!)!);
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: "1", destination: "3.1,101.1" });
  });
});
