import { directionsUrl } from "./booking-links";
import type { Amenity } from "./facilities";
import { slotStartsAt } from "./time";
import type { Booking, Venue } from "./types";

const ARRIVAL_AMENITIES = ["free_parking", "paid_parking", "transit", "wheelchair"] as const satisfies readonly Amenity[];
export type ArrivalAmenity = (typeof ARRIVAL_AMENITIES)[number];
export type ArrivalVenue = { address: string; lat: number | null; lng: number | null; amenities: ArrivalAmenity[] };

/** Only the venue destination and reported facilities; never booking or player credentials. */
export function arrivalVenue(venue: Pick<Venue, "address" | "lat" | "lng" | "amenities">): ArrivalVenue {
  const pin = typeof venue.lat === "number" && Number.isFinite(venue.lat) && Math.abs(venue.lat) <= 90 &&
    typeof venue.lng === "number" && Number.isFinite(venue.lng) && Math.abs(venue.lng) <= 180;
  return { address: venue.address?.trim() ?? "", lat: pin ? venue.lat : null, lng: pin ? venue.lng : null,
    amenities: ARRIVAL_AMENITIES.filter(a => venue.amenities?.includes(a)) };
}

export function arrivalDirections(venue: ArrivalVenue): string | null {
  return directionsUrl(arrivalVenue(venue));
}

type ArrivalBooking = Pick<Booking, "status" | "noShow" | "releasedUnpaid" | "holdUntil" | "paymentStatus" | "endsAt" | "date" | "endHour">;

/** Display guidance only: never grants permission to enter or check in. */
export function showArrival(booking: ArrivalBooking, now: number, zone?: string): boolean {
  if (booking.status !== "confirmed" || booking.noShow || booking.releasedUnpaid ||
      (booking.holdUntil && booking.paymentStatus === "unpaid")) return false;
  const end = booking.endsAt ? Date.parse(booking.endsAt) : slotStartsAt(booking.date, booking.endHour, zone).getTime();
  return Number.isFinite(end) && now < end;
}
