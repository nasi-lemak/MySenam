import QRCode from "qrcode";
import { venueBaseUrl } from "./storefront";
import { BRAND } from "./brand-colours";
import { withSource } from "./booking-source";

/**
 * A venue's own booking link — on its storefront domain if it has one — and
 * the same link as a QR code, for the counter, the door and the WhatsApp
 * group: the cheapest way a venue has to move its regulars online.
 *
 * Given `own`, the link says it is the venue's own (`via=venue_link`) with the
 * venue's campaign tag if it has one (`c=`), so bookings made from it are
 * counted as the venue's link's in its reports (lib/booking-source.ts). Nothing
 * else rides on it: no cookie, nothing about whoever follows it.
 */
export async function venueBookingUrl(venueId: number, own?: { tag?: string | null }): Promise<string> {
  const plain = `${await venueBaseUrl(venueId)}/venue/${venueId}`;
  return own ? withSource(plain, "venue_link", own.tag) : plain;
}

/** The venue's own link as a QR code (`venueBookingUrl` with `own`), with its tag if one is given. */
export async function venueQrSvg(venueId: number, tag?: string | null): Promise<string> {
  return QRCode.toString(await venueBookingUrl(venueId, { tag }), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: BRAND.ink, light: BRAND.white },
  });
}
