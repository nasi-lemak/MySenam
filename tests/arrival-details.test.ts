import { describe, expect, it } from "vitest";
import { arrivalPinDirections, arrivalVenue, arrivalWithProvenance, hasParkingGuidance, readVenueArrival, storedVenueArrival, type VenueArrival } from "@/lib/venue-arrival";

/**
 * Draft #75–#76's arrival tests, on the released arrival record (`venues.arrival`, lib/venue-arrival.ts): its note and
 * destinations, and each pin's submission channel. The draft's own fields (a parking pin and an entrance pin, parking
 * charges, floor, landmarks, accessibility) were not kept (docs/audits/draft-reconciliation-2026-12-16.md).
 */
describe("venue-authored arrival details", () => {
  it("projects only venue-authored information and sends only the selected map destination", () => {
    const arrival: VenueArrival = { note: "", points: [{ kind: "parking", name: "P1", note: "", lat: 3.1, lng: 101.1 }] };
    const v = arrivalVenue({ address: "Court", lat: 3, lng: 101, amenities: [], arrival });
    expect(v.arrival).toEqual(arrival);
    const pin = v.arrival!.points[0];
    const url = new URL(arrivalPinDirections({ lat: pin.lat!, lng: pin.lng! })!);
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: "1", destination: "3.1,101.1" });
  });
  it("tolerates invalid historical storage", () => {
    expect(storedVenueArrival("not json")).toBeNull();
  });
});

describe("canonical arrival destinations", () => {
  const point = { kind: "parking", name: "P1", note: "RM2", lat: 3, lng: 101 } as const;
  it("accepts the note/points format", () => {
    const arrival = readVenueArrival({ note: "Use side road", points: [point, { ...point, kind: "dropoff", name: "Gate B" }, { ...point, kind: "entrance", lat: null, lng: null }] });
    expect(arrival?.points).toHaveLength(3);
    expect(hasParkingGuidance(arrival)).toBe(true);
    expect(storedVenueArrival(JSON.stringify(arrival))).toEqual(arrival);
  });
  it("rejects partial pins and excessive destinations", () => {
    for (const bad of [
      { note: "", points: [{ ...point, lng: null }] },
      { note: "", points: Array.from({ length: 7 }, (_, i) => ({ ...point, name: String(i) })) },
    ]) expect(readVenueArrival(bad)).toBeUndefined();
    expect(readVenueArrival({ note: "", points: [] })).toBeNull();
  });
});

describe("arrival coordinate submission provenance", () => {
  const point = { kind: "parking", name: "P1", note: "", lat: 3, lng: 101 } as const;
  const one = (p: object): VenueArrival => ({ note: "", points: [p as VenueArrival["points"][number]] });
  it("does not upgrade a legacy pin when it is merely renamed", () => {
    const result = arrivalWithProvenance(one({ ...point, name: "Renamed", coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } }), one(point));
    expect(result?.points[0].coordinateOrigin).toEqual({ source: "unknown" });
  });
  it("assigns the server submission channel to a changed pin, preserving the reported editing method only", () => {
    const result = arrivalWithProvenance(one({ ...point, lat: 3.1, coordinateOrigin: { source: "unknown", reportedMethod: "manual" } }), one(point));
    expect(result?.points[0].coordinateOrigin).toEqual({ source: "venue-submitted", reportedMethod: "manual" });
    expect(storedVenueArrival(JSON.stringify(result), { withOrigins: true })).toEqual(result);
    // What the venue reads as leaves the origin out: shown and edited as before.
    expect(storedVenueArrival(JSON.stringify(result))?.points[0]).not.toHaveProperty("coordinateOrigin");
  });
  it("preserves saved provenance across destination reordering and note edits", () => {
    const saved = { ...point, coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } } as const;
    const result = arrivalWithProvenance({ note: "", points: [{ ...point, lat: 3.2 }, { ...point, note: "Different note" }] }, one(saved));
    expect(result?.points[1].coordinateOrigin).toEqual(saved.coordinateOrigin);
  });
  it("removes provenance with coordinates and rejects unsupported provider claims", () => {
    expect(arrivalWithProvenance(one({ ...point, lat: null, lng: null, note: "Follow signs", coordinateOrigin: { source: "venue-submitted" } }))?.points[0].coordinateOrigin).toBeUndefined();
    expect(readVenueArrival(one({ ...point, coordinateOrigin: { source: "google" } }))).toBeUndefined();
  });
});
