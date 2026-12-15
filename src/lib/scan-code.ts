import { normaliseBookingCode } from "./booking-code";

/**
 * What a QR code read by the staff scanner is (ADR 0097), browser-safe. A booking's own code carries its check-in link
 * (`/checkin/<token>`, app/api/checkin/qr/route.ts): the token, checked in by the desk's rules. A booking code (as on a
 * printed confirmation) is that code. The venue's self check-in poster (`/checkin/entry/<court>`) carries nobody's
 * booking: said so, so staff scan the customer's instead. A customer's counter code for a first-time offer
 * (`counter-offer:` and six digits, lib/counter-promo.ts) is no booking either: said so, so staff enter it on the booking
 * form. Anything else is not a booking.
 */
export type ScannedCode = { kind: "token"; token: string } | { kind: "code"; code: string } | { kind: "poster" } | { kind: "counterPromo" } | { kind: "other" };

/** What a counter code's QR code carries: this and the six digits, nothing else (no address, no token). */
export const COUNTER_OFFER_QR_PREFIX = "counter-offer:";

export function readScannedCode(text: string): ScannedCode {
  const s = text.trim();
  if (/\/checkin\/entry\/\d+/.test(s)) return { kind: "poster" };
  if (s.toLowerCase().startsWith(COUNTER_OFFER_QR_PREFIX)) return { kind: "counterPromo" };
  const link = /\/checkin\/([a-f0-9]{32})(?:[/?#]|$)/.exec(s);
  if (link) return { kind: "token", token: link[1] };
  if (/^[a-f0-9]{32}$/.test(s)) return { kind: "token", token: s };
  const code = normaliseBookingCode(s);
  if (/^(MS|SR)-[A-Z0-9]{6}$/.test(code)) return { kind: "code", code };
  return { kind: "other" };
}

/** Six digits as typed (spaces and a dash between threes allowed) or as the QR code carries them, or null. */
export function readCounterCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const bare = value.trim();
  const digits = (bare.toLowerCase().startsWith(COUNTER_OFFER_QR_PREFIX) ? bare.slice(COUNTER_OFFER_QR_PREFIX.length) : bare).replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}
