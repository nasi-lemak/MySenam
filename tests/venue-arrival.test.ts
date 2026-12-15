import { describe, expect, it } from "vitest";
import { arrivalDirections, arrivalVenue, showArrival } from "@/lib/venue-arrival";

describe("booking arrival guidance", () => {
  it("projects only the venue destination and relevant declared amenities", () => {
    const venue = { address: "Arena & Court", lat: 3.1, lng: 101.6, amenities: ["showers", "paid_parking", "transit"] as const, phone: "SECRET" };
    const view = arrivalVenue({ ...venue, amenities: [...venue.amenities] });
    expect(view).toEqual({ address: "Arena & Court", lat: 3.1, lng: 101.6, amenities: ["paid_parking", "transit"] });
    const url = new URL(arrivalDirections(view)!);
    expect(url.origin).toBe("https://www.google.com");
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: "1", destination: "3.1,101.6" });
  });

  it("falls back to the address for missing or invalid pins, or omits directions entirely", () => {
    const view = arrivalVenue({ address: "A & B", lat: NaN, lng: 101, amenities: [] });
    expect(new URL(arrivalDirections(view)!).searchParams.get("destination")).toBe("A & B");
    expect(arrivalDirections({ ...view, address: "" })).toBeNull();
  });

  const booking = { status: "confirmed", noShow: false, paymentStatus: "paid", date: "2026-12-15", endHour: 25, endsAt: "2026-12-15T17:00:00Z" } as const;
  const now = Date.parse("2026-12-15T16:30:00Z");
  it("shows upcoming and overnight sessions until their actual end", () => {
    expect(showArrival(booking, now, "Asia/Kuala_Lumpur")).toBe(true);
    expect(showArrival({ ...booking, endsAt: undefined }, now, "Asia/Kuala_Lumpur")).toBe(true);
    expect(showArrival(booking, Date.parse(booking.endsAt))).toBe(false);
  });
  it("does not promote travel for cancelled, missed, released or held-unpaid bookings", () => {
    expect(showArrival({ ...booking, status: "cancelled" }, now)).toBe(false);
    expect(showArrival({ ...booking, noShow: true }, now)).toBe(false);
    expect(showArrival({ ...booking, releasedUnpaid: true }, now)).toBe(false);
    expect(showArrival({ ...booking, holdUntil: "2026-12-15T16:45:00Z", paymentStatus: "unpaid" }, now)).toBe(false);
    expect(showArrival({ ...booking, paymentStatus: "unpaid" }, now)).toBe(true);
  });
});
