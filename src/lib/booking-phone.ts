/**
 * The phone number a customer proves a booking with, beside its code, on a request that only reads
 * (docs/architecture/security.md#a-bookings-phone-never-in-an-address, B152): sent in this header, never in the request's
 * address, where a browser's history, a referrer or anything logging request addresses in front of the app would keep it.
 * A request that changes something carries it in its JSON body, as it always has. A header rather than a body because these
 * are reads (`GET`, as before: the same routes, rate limits and answers), and because the routes' `POST` already means
 * acting on the booking.
 *
 * Shared by the pages (`withBookingPhone`) and the routes (`bookingPhone`), so it imports nothing.
 */
export const BOOKING_PHONE_HEADER = "X-Booking-Phone";

/** What a read answered with a booking's phone carries, so that no browser or shared cache keeps it. */
export const PRIVATE_ANSWER = { "Cache-Control": "private, no-store" } as const;

/** `fetch` options for such a read: never cached, the phone in its header (encoded, so whatever was typed can be sent). */
export function withBookingPhone(phone: string): RequestInit {
  return { cache: "no-store", headers: { [BOOKING_PHONE_HEADER]: encodeURIComponent(phone) } };
}

/**
 * The phone a request carries for its booking: from the header only. A `phone` in the address is never read, so a client
 * that put it there is answered as one that sent none.
 */
export function bookingPhone(req: { headers: Headers }): string | null {
  const raw = req.headers.get(BOOKING_PHONE_HEADER);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** A management refresh carries its existing signed link only in a request header. */
export function withBookingManagement(phone: string, token: string | null): RequestInit {
  return { cache: "no-store", headers: { [BOOKING_PHONE_HEADER]: encodeURIComponent(phone), ...(token ? { "X-Booking-Link": token } : {}) } };
}
