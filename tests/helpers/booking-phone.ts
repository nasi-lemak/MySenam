import { bookingLinkToken } from "../../src/lib/booking-access";
import { getDb } from "../../src/lib/db";
import { BOOKING_LINK_HEADER, BOOKING_PHONE_HEADER } from "../../src/lib/booking-phone";

/** A request carrying a booking's phone where the routes read it: in its header, never its address (lib/booking-phone.ts, B152). */
export function withPhone<R extends Request>(req: R, phone: string): R {
  req.headers.set(BOOKING_PHONE_HEADER, encodeURIComponent(phone));
  return req;
}

/**
 * A request carrying the booking's own signed link (lib/booking-management.ts, S38): what the booker's messages and My
 * Booking hold, beside the code and phone, to see the booking whole or change it. A link made today works for any booking.
 */
export function withLink<R extends Request>(req: R, code: string): R {
  req.headers.set(BOOKING_LINK_HEADER, bookingLinkToken(code, new Date().toISOString().slice(0, 10)));
  return req;
}

/** The booker's own request (`withLink`) where it names a booking by its code in the address or its JSON body, and no one is signed in. */
export function asBooker<R extends Request>(req: R, body?: unknown, cookie?: string | null): R {
  if (cookie) return req;
  const code = (body as { code?: unknown } | null | undefined)?.code ?? new URL(req.url).searchParams.get("code");
  return typeof code === "string" && code !== "" ? withLink(req, code) : req;
}

/** The signed link of a weekly series' first booking, as its messages carry (`mayManageSeries`, S38). */
export async function seriesLinkToken(seriesCode: string): Promise<string> {
  const row = (await getDb().prepare("SELECT code FROM bookings WHERE UPPER(series_code) = UPPER(?) ORDER BY date, start_min LIMIT 1").get(seriesCode)) as { code: string } | undefined;
  if (!row) throw new Error(`no series ${seriesCode}`);
  return bookingLinkToken(row.code, new Date().toISOString().slice(0, 10));
}
