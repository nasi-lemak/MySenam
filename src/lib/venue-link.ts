import QRCode from "qrcode";
import { venueBaseUrl } from "./storefront";
import { BRAND } from "./brand-colours";
import { withSource } from "./booking-source";
import { getVenue } from "./store";
import { sportsOf } from "./court-activities";

/**
 * A venue's own booking link — on its storefront domain if it has one — and
 * the same link as a QR code, for the counter, the door and the WhatsApp
 * group: the cheapest way a venue has to move its regulars online.
 *
 * Given `own`, the link says it is the venue's own (`via=venue_link`) with the
 * venue's campaign tag if it has one (`c=`), so bookings made from it are
 * counted as the venue's link's in its reports (lib/booking-source.ts). Nothing
 * else rides on it: no cookie, nothing about whoever follows it.
 *
 * With `sport`, the link for one of the venue's activities: its page opens on that activity (`?sport=`), as the
 * front page's cards open it. The caller checks the venue offers it (`venueActivity`).
 */
export async function venueBookingUrl(venueId: number, own?: { tag?: string | null }, sport?: string | null): Promise<string> {
  const plain = `${await venueBaseUrl(venueId)}/venue/${venueId}${sport ? `?sport=${encodeURIComponent(sport)}` : ""}`;
  return own ? withSource(plain, "venue_link", own.tag) : plain;
}

/** `sport` where the venue offers it (its resources' activities), else null: a link never names one it does not. */
export async function venueActivity(venueId: number, sport: string | null | undefined): Promise<string | null> {
  if (!sport) return null;
  const venue = await getVenue(venueId);
  return venue && sportsOf(venue.courts).includes(sport) ? sport : null;
}

/** The venue's own link as a QR code (`venueBookingUrl` with `own`), with its tag and activity if given. */
export async function venueQrSvg(venueId: number, tag?: string | null, sport?: string | null): Promise<string> {
  return QRCode.toString(await venueBookingUrl(venueId, { tag }, sport), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: BRAND.ink, light: BRAND.white },
  });
}
