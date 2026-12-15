import { describe, expect, it } from "vitest";
import { arrivalPoints, arrivalWithProvenance, hasParkingGuidance, parseArrivalDetails, storedArrivalDetails } from "@/lib/arrival-details";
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

describe("canonical arrival destinations", () => {
  const point = { kind: "parking", name: "P1", note: "RM2", lat: 3, lng: 101 } as const;
  it("accepts the PR25 note/points format, plus general guidance", () => {
    const details = parseArrivalDetails({ note: "Use side road", points: [point, { ...point, kind: "dropoff", name: "Gate B" }, { ...point, kind: "entrance", lat: null, lng: null }], floor: "L3" });
    expect(arrivalPoints(details)).toHaveLength(3);
    expect(hasParkingGuidance(details)).toBe(true);
    expect(storedArrivalDetails(JSON.stringify(details))).toEqual(details);
  });
  it("projects legacy singleton pins and names without adding duplicate records", () => {
    expect(arrivalPoints({ parkingName: "P2", parkingPin: { lat: 3, lng: 101 }, entranceName: "Door A" })).toEqual([
      { kind: "parking", name: "P2", note: "", lat: 3, lng: 101 },
      { kind: "entrance", name: "Door A", note: "", lat: null, lng: null },
    ]);
  });
  it("rejects duplicates, mixed representations, partial pins, unexpected fields and excessive destinations", () => {
    for (const bad of [
      { points: [point, point] },
      { points: [point], parkingPin: { lat: 3, lng: 101 } },
      { points: [{ ...point, lng: null }] },
      { points: [{ ...point, secret: "code" }] },
      { points: Array.from({ length: 7 }, (_, i) => ({ ...point, name: String(i) })) },
    ]) expect(parseArrivalDetails(bad)).toBeUndefined();
    expect(parseArrivalDetails({ points: [] })).toBeNull();
  });
});


describe("arrival coordinate submission provenance", () => {
  const point = { kind: "parking", name: "P1", note: "", lat: 3, lng: 101 } as const;
  it("does not upgrade a legacy pin when it is merely renamed", () => {
    const result = arrivalWithProvenance({ points: [{ ...point, name: "Renamed", coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } }] }, { parkingPin: { lat: 3, lng: 101 } });
    expect(result?.points?.[0].coordinateOrigin).toEqual({ source: "unknown" });
  });
  it("assigns the server submission channel to a changed pin, preserving the reported editing method only", () => {
    const result = arrivalWithProvenance({ points: [{ ...point, lat: 3.1, coordinateOrigin: { source: "unknown", reportedMethod: "manual" } }] }, { points: [point] });
    expect(result?.points?.[0].coordinateOrigin).toEqual({ source: "venue-submitted", reportedMethod: "manual" });
    expect(storedArrivalDetails(JSON.stringify(result))).toEqual(result);
  });
  it("preserves saved provenance across destination reordering and note edits", () => {
    const saved = { ...point, coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } } as const;
    const result = arrivalWithProvenance({ points: [{ ...point, lat: 3.2 }, { ...point, note: "Different note" }] }, { points: [saved] });
    expect(result?.points?.[1].coordinateOrigin).toEqual(saved.coordinateOrigin);
  });
  it("removes provenance with coordinates and rejects unsupported provider claims and duplicate pins with changed origin", () => {
    expect(arrivalWithProvenance({ points: [{ ...point, lat: null, lng: null, coordinateOrigin: { source: "venue-submitted" } }] })?.points?.[0].coordinateOrigin).toBeUndefined();
    expect(parseArrivalDetails({ points: [{ ...point, coordinateOrigin: { source: "google" } }] })).toBeUndefined();
    expect(parseArrivalDetails({ points: [point, { ...point, coordinateOrigin: { source: "venue-submitted" } }] })).toBeUndefined();
  });
});
