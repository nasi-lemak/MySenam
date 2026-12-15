import { describe, expect, it } from "vitest";
import { journeyHref } from "@/lib/player-journey";

describe("player discovery handoffs", () => {
  it("carries the chosen activity, day and place across discovery modes", () => {
    const href = journeyHref("/classes", { sport: "badminton", date: "2026-12-18", near: { lat: 3.14, lng: 101.69, km: 10, where: "Petaling Jaya" } });
    const url = new URL(href, "https://example.test");
    expect(url.pathname).toBe("/classes");
    expect(Object.fromEntries(url.searchParams)).toEqual({ sport: "badminton", date: "2026-12-18", near: "3.14000,101.69000", km: "10", where: "Petaling Jaya" });
  });
  it("never forwards credentials, booking identity or unsupported mode filters", () => {
    const choice = { sport: "tennis", code: "SECRET", t: "PROOF", level: "beginner", host: true, person: 5, area: "Bangsar" };
    expect(journeyHref("/games", choice)).toBe("/games?sport=tennis");
    expect(journeyHref("/search", choice)).toBe("/search?sport=tennis&area=Bangsar");
  });
  it("omits an invalid location or activity and never constructs an external URL", () => {
    expect(journeyHref("/search", { sport: "//evil.example", near: { lat: 91, lng: 0, km: 10 }, date: "invalid" })).toBe("/search");
  });
  it("does not invent filters for newcomers", () => {
    expect(journeyHref("/classes", {})).toBe("/classes");
  });
});
