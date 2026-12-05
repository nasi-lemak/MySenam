import { normaliseBookingCode } from "./booking-code";

/**
 * What a QR code read by the staff scanner is (ADR 0097), browser-safe. A booking's own code carries its check-in link
 * (`/checkin/<token>`, app/api/checkin/qr/route.ts): the token, checked in by the desk's rules. A booking code (as on a
 * printed confirmation) is that code. The venue's self check-in poster (`/checkin/entry/<court>`) carries nobody's
 * booking: said so, so staff scan the customer's instead. Anything else is not a booking.
 */
export type ScannedCode = { kind: "token"; token: string } | { kind: "code"; code: string } | { kind: "poster" } | { kind: "other" };

export function readScannedCode(text: string): ScannedCode {
  const s = text.trim();
  if (/\/checkin\/entry\/\d+/.test(s)) return { kind: "poster" };
  const link = /\/checkin\/([a-f0-9]{32})(?:[/?#]|$)/.exec(s);
  if (link) return { kind: "token", token: link[1] };
  if (/^[a-f0-9]{32}$/.test(s)) return { kind: "token", token: s };
  const code = normaliseBookingCode(s);
  if (/^(MS|SR)-[A-Z0-9]{6}$/.test(code)) return { kind: "code", code };
  return { kind: "other" };
}
