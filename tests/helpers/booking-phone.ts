import { BOOKING_PHONE_HEADER } from "../../src/lib/booking-phone";

/** A request carrying a booking's phone where the routes read it: in its header, never its address (lib/booking-phone.ts, B152). */
export function withPhone<R extends Request>(req: R, phone: string): R {
  req.headers.set(BOOKING_PHONE_HEADER, encodeURIComponent(phone));
  return req;
}
