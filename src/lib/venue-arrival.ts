import { locationCredit, type LocationCredit } from "./independent-location";
import type { AddressDetails } from "./venue-address";
import { directionsUrl } from "./booking-links";
import { readGooglePlaceId } from "./google-place-id";
import { storedArrivalDetails, type ArrivalDetails, type ArrivalPin } from "./arrival-details";
import type { Amenity } from "./facilities";
import { slotStartsAt } from "./time";
import type { Booking, Venue } from "./types";

const ARRIVAL_AMENITIES = ["free_parking", "paid_parking", "transit", "wheelchair"] as const satisfies readonly Amenity[];
export type ArrivalAmenity = (typeof ARRIVAL_AMENITIES)[number];
export type ArrivalVenue = { address: string; lat: number | null; lng: number | null; amenities: ArrivalAmenity[]; googlePlaceId?: string; addressDetails?: AddressDetails | null; locationCredit?: LocationCredit | null; arrivalDetails?: ArrivalDetails };

/** Only the venue destination and reported facilities; never booking or player credentials. */
export function arrivalVenue(venue: Pick<Venue, "address" | "lat" | "lng" | "amenities" | "arrivalDetails" | "googlePlaceId" | "addressDetails" | "independentLocation"> & { locationCredit?: LocationCredit | null }): ArrivalVenue {
  const pin = typeof venue.lat === "number" && Number.isFinite(venue.lat) && Math.abs(venue.lat) <= 90 &&
    typeof venue.lng === "number" && Number.isFinite(venue.lng) && Math.abs(venue.lng) <= 180;
  const details = storedArrivalDetails(venue.arrivalDetails);
  const googlePlaceId = readGooglePlaceId(venue.googlePlaceId);
  const credit = locationCredit(venue.independentLocation ?? venue.locationCredit);
  return { ...(credit ? { locationCredit: credit } : {}), address: venue.address?.trim() ?? "", lat: pin ? venue.lat : null, lng: pin ? venue.lng : null,
    ...(googlePlaceId ? { googlePlaceId } : {}),
    ...(venue.addressDetails ? { addressDetails: venue.addressDetails } : {}),
    amenities: ARRIVAL_AMENITIES.filter(a => venue.amenities?.includes(a)), ...(details ? { arrivalDetails: details } : {}) };
}

export function arrivalDirections(venue: ArrivalVenue): string | null {
  return directionsUrl(arrivalVenue(venue));
}

/** Explicitly selected parking/entrance destination, never the booking or device location. */
export function arrivalPinDirections(pin: ArrivalPin): string | null {
  return directionsUrl(arrivalVenue({ address: "", lat: pin.lat, lng: pin.lng, amenities: [] }));
}

type ArrivalBooking = Pick<Booking, "status" | "noShow" | "releasedUnpaid" | "holdUntil" | "paymentStatus" | "endsAt" | "date" | "endHour">;

/** Display guidance only: never grants permission to enter or check in. */
export function showArrival(booking: ArrivalBooking, now: number, zone?: string): boolean {
  if (booking.status !== "confirmed" || booking.noShow || booking.releasedUnpaid ||
      (booking.holdUntil && booking.paymentStatus === "unpaid")) return false;
  const end = booking.endsAt ? Date.parse(booking.endsAt) : slotStartsAt(booking.date, booking.endHour, zone).getTime();
  return Number.isFinite(end) && now < end;
}
