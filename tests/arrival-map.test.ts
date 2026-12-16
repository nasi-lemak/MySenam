import { describe, expect, it } from "vitest";
import { arrivalMapDestinations } from "@/lib/arrival-map";
import { arrivalDirections } from "@/lib/arrival-directions";

const at = (kind: "parking" | "entrance", name: string, lat: number, lng: number) => ({ kind, name, note: "", lat, lng });

describe("shared arrival maps", () => {
  it("keeps venue, parking and entrance distinct and ordered", () => {
    expect(arrivalMapDestinations({ lat: 3, lng: 101, arrival: { note: "", points: [at("parking", "P", 3.1, 101.1), at("entrance", "E", 3.2, 101.2)] } }).map(p => p.kind)).toEqual(["venue", "parking", "entrance"]);
  });
  it("keeps real arrival pins without a venue pin, and omits invalid pins", () => {
    expect(arrivalMapDestinations({ lat: NaN, lng: 101, arrival: { note: "", points: [at("parking", "P", 91, 0), at("entrance", "E", 3, 101)] } })).toEqual([{ kind: "entrance", name: "E", lat: 3, lng: 101 }]);
    expect(arrivalMapDestinations({ lat: null, lng: null })).toEqual([]);
  });
  it("passes only the chosen destination to each navigation provider (the released links, lib/arrival-directions.ts)", () => {
    const links = arrivalDirections({ lat: 3.1, lng: 101.1 });
    expect(links.map(l => l.label)).toEqual(["Google Maps", "Apple Maps", "Waze"]);
    for (const link of links) expect(decodeURIComponent(link.href)).toContain("3.1,101.1");
    expect(Object.fromEntries(new URL(links[0].href).searchParams)).toEqual({ api: "1", destination: "3.1,101.1" });
    expect(Object.fromEntries(new URL(links[1].href).searchParams)).toEqual({ daddr: "3.1,101.1" });
    expect(Object.fromEntries(new URL(links[2].href).searchParams)).toEqual({ ll: "3.1,101.1", navigate: "yes" });
  });
});

it("maps independently named destinations of the same kind and skips unpinned instructions", () => {
  const points = arrivalMapDestinations({ lat: 3, lng: 101, arrival: { note: "", points: [
    { kind: "parking", name: "P1", note: "", lat: 3.1, lng: 101.1 },
    { kind: "parking", name: "P2", note: "", lat: 3.2, lng: 101.2 },
    { kind: "dropoff", name: "Gate B", note: "", lat: 3.3, lng: 101.3 },
    { kind: "entrance", name: "Door", note: "Follow signs", lat: null, lng: null },
  ] } });
  expect(points.map(p => p.kind)).toEqual(["venue", "parking", "parking", "dropoff"]);
  expect(points.map(p => p.name)).toEqual([undefined, "P1", "P2", "Gate B"]);
});
