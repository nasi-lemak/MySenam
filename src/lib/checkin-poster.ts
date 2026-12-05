import QRCode from "qrcode";
import { venueBaseUrl } from "./storefront";
import { BRAND } from "./brand-colours";
import { isLocale, type Locale } from "./i18n";

/**
 * The self check-in poster (ADR 0097, docs/features/venue-operations.md#the-self-check-in-poster): a resource's own
 * check-in page (`/checkin/entry/<court>`, lib/entries.ts) as a link on the venue's storefront domain and as a QR code.
 * Nothing in it is anybody's: no customer, no token, no staff credential. The same link for every customer, so a
 * check-in made from it is self-reported and never proves the person was there; staff confirm what they see.
 */
export async function checkInPosterUrl(venueId: number, courtId: number): Promise<string> {
  return `${await venueBaseUrl(venueId)}/checkin/entry/${courtId}`;
}

export async function checkInPosterQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: BRAND.ink, light: BRAND.white } });
}

export type PosterSize = "a4" | "a5";

/** The size asked for (`?size=`), A4 unless A5 is. */
export function posterSize(asked: unknown): PosterSize {
  return asked === "a5" ? "a5" : "a4";
}

/** The second language under the English (`?lang=`): Malay unless another of the site's is asked; none for `en`. */
export function posterSecondLanguage(asked: unknown): Exclude<Locale, "en"> | null {
  if (asked === "en") return null;
  return typeof asked === "string" && isLocale(asked) && asked !== "en" ? asked : "ms";
}
