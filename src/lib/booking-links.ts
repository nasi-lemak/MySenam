import { locationCredit, type LocationCredit } from "./independent-location";
import { readGooglePlaceId } from "./google-place-id";
// Client-safe helpers for sharing/exporting a booking. Court times are local
// to the install (lib/region.ts); calendar formats want UTC.
import { DEFAULT_SITE_NAME } from "./site";
import { money, shortDate } from "./region";
import type { T } from "./i18n";
import { formatHour, slotStartsAt } from "./time";

export interface BookingShareInfo {
  /** The venue's time zone, which the times are in; the install's if not given. */
  timeZone?: string;
  /** What the install is called, for the text that names it. */
  siteName?: string;
  code: string;
  date: string; // YYYY-MM-DD, local
  startHour: number;
  endHour: number;
  courtName: string;
  venueName: string;
  venueAddress?: string;
  locationCredit?: LocationCredit | null;
  totalPrice: number;
}

/** Include compact source credit when the shared address is present; no provider candidate data. */
function addressCredit(b: BookingShareInfo): string {
  const credit = b.venueAddress?.trim() ? locationCredit(b.locationCredit) : null;
  if (!credit) return "";
  const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  const source = clean(credit.attribution);
  return "\nGeoapify · © OpenStreetMap contributors" +
    (["© OpenStreetMap contributors", "OpenStreetMap contributors"].includes(source) ? "" : " · " + source) +
    " · " + clean(credit.license) + " · https://www.geoapify.com/ · https://www.openstreetmap.org/copyright";
}

/** A venue's wall-clock time as a calendar's UTC stamp, in the venue's zone (the install's if not given). */
export function toUtcStamp(date: string, localHour: number, zone?: string): string {
  return slotStartsAt(date, localHour, zone).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * A value as a calendar file may carry it.
 *
 * Comma, semicolon and backslash separate things inside an iCalendar text
 * value (RFC 5545 §3.3.11), so a venue called "Arena, Petaling Jaya" ends the
 * field at the comma and a reader takes whatever follows as another property.
 * The backslash goes first: escaping it after the others would escape the
 * escapes.
 */
export function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Wrap a long line the way the format wants it.
 *
 * A content line may not exceed 75 octets; longer ones are continued on the
 * next line beginning with a space. An address plus a long venue name goes past
 * that easily, and a strict reader rejects the whole file rather than the line.
 */
export function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let at = 0;
  let limit = 75;
  while (at < bytes.length) {
    // Never split inside a multi-byte character.
    let take = Math.min(limit, bytes.length - at);
    while (take > 1 && (bytes[at + take] & 0xc0) === 0x80) take--;
    parts.push(bytes.subarray(at, at + take).toString("utf8"));
    at += take;
    limit = 74; // a continuation line spends one octet on its leading space
  }
  return parts.join("\r\n ");
}

/** One booking as a calendar file. */
export function icsContent(b: BookingShareInfo): string {
  return icsCalendar([b]);
}

/** Several bookings — each week of a series — as one calendar file. */
export function icsCalendar(list: BookingShareInfo[]): string {
  const site = list[0]?.siteName ?? DEFAULT_SITE_NAME;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(site)}//Booking//EN`,
    "METHOD:PUBLISH",
    ...list.flatMap((b) => [
      "BEGIN:VEVENT",
      `UID:${b.code}@mysenam`,
      `DTSTAMP:${toUtcStamp(b.date, b.startHour, b.timeZone)}`,
      `DTSTART:${toUtcStamp(b.date, b.startHour, b.timeZone)}`,
      `DTEND:${toUtcStamp(b.date, b.endHour, b.timeZone)}`,
      `SUMMARY:${icsText(`${b.courtName} @ ${b.venueName}`)}`,
      `DESCRIPTION:${icsText(`${b.siteName ?? DEFAULT_SITE_NAME} booking ${b.code}. Total ${money(b.totalPrice)}.${addressCredit(b)}`)}`,
      ...(b.venueAddress ? [`LOCATION:${icsText(b.venueAddress)}`] : []),
      // A reminder an hour before, on whatever calendar it lands in.
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`${b.courtName} @ ${b.venueName}`)}`,
      "TRIGGER:-PT1H",
      "END:VALARM",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n");
}

export function downloadIcs(b: BookingShareInfo) {
  const blob = new Blob([icsContent(b)], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mysenam-${b.code}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

export function googleCalendarUrl(b: BookingShareInfo): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${b.courtName} @ ${b.venueName}`,
    dates: `${toUtcStamp(b.date, b.startHour, b.timeZone)}/${toUtcStamp(b.date, b.endHour, b.timeZone)}`,
    details: `${b.siteName ?? DEFAULT_SITE_NAME} booking ${b.code}. Total ${money(b.totalPrice)}.${addressCredit(b)}`,
    ...(b.venueAddress ? { location: b.venueAddress } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * A booking as a WhatsApp message to the people coming: what, where (with the venue's address where it has one),
 * when, the price and the code. In the customer's language when given their translator, else English. Never the link
 * that manages the booking, the check-in pass or a door code: those are the customer's own.
 */
export function whatsappShareUrl(b: BookingShareInfo, t?: T): string {
  const site = b.siteName ?? t?.site ?? DEFAULT_SITE_NAME;
  const text = t
    ? t("done.shareText", {
        site,
        court: b.courtName,
        venue: b.venueName,
        date: shortDate(b.date, t.locale, true),
        time: `${formatHour(b.startHour, t.locale)} – ${formatHour(b.endHour, t.locale)}`,
        price: money(b.totalPrice),
        code: b.code,
      })
    : `🏸 Court booked on ${site}!\n\n` +
      `${b.courtName} @ ${b.venueName}\n` +
      `📅 ${b.date}, ${formatHour(b.startHour)} – ${formatHour(b.endHour)}\n` +
      `💰 ${money(b.totalPrice)}\n` +
      `🎟️ Code: ${b.code}\n\nSee you there!`;
  const where = b.venueAddress ? `\n📍 ${b.venueAddress}` : "";
  return `https://wa.me/?text=${encodeURIComponent(text + where + addressCredit(b))}`;
}

/** Directions to a venue in Google Maps: by its pin where it has one, else by its address; null with neither. */
export function directionsUrl(venue: { lat?: number | null; lng?: number | null; address?: string | null; googlePlaceId?: string | null }): string | null {
  const id = readGooglePlaceId(venue.googlePlaceId);
  if (id) return "https://www.google.com/maps/dir/?" + new URLSearchParams({ api: "1", destination: venue.address?.trim() || "Venue", destination_place_id: id });
  if (typeof venue.lat === "number" && typeof venue.lng === "number")
    return `https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lng}`;
  const address = venue.address?.trim();
  return address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : null;
}
