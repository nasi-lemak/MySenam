import { describe, expect, it } from "vitest";
import { vectorMapPolicy, vectorPosition, validMapPoint } from "../src/lib/vector-map-config";

describe("vector map renderer", () => {
  it("only allows the explicit tile origin and worker support when opted in", () => {
    expect(vectorMapPolicy(false)).toEqual({ connect: "", worker: null });
    expect(vectorMapPolicy(true)).toEqual({ connect: " https://tiles.openfreemap.org", worker: "worker-src 'self' blob:" });
  });
  it("converts latitude/longitude to GeoJSON order without rounding", () => {
    expect(vectorPosition({ lat: 3.123456, lng: 101.654321 })).toEqual([101.654321, 3.123456]);
  });
  it("rejects non-finite and outside-Mercator coordinates", () => {
    expect(validMapPoint({ lat: 3, lng: 101 })).toBe(true);
    expect(validMapPoint({ lat: 86, lng: 101 })).toBe(false);
    expect(validMapPoint({ lat: 3, lng: 181 })).toBe(false);
    expect(validMapPoint({ lat: NaN, lng: 101 })).toBe(false);
    expect(validMapPoint(null)).toBe(false);
  });
});
