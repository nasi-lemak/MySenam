import type { MyBookingStart } from "../../src/lib/my-booking-view";

/**
 * What the server draws My Booking with (lib/my-booking-view.ts `myBookingStart`), for a component test of the page:
 * nobody signed in and no booking unless given; a booking and the account's list as loosely as the test writes them.
 */
export function myBookingStartOf(over: Omit<Partial<MyBookingStart>, "found" | "mine"> & { found?: unknown; mine?: unknown[] | null } = {}): MyBookingStart {
  const { found, mine, ...rest } = over;
  return {
    signedIn: mine != null,
    mine: (mine ?? null) as MyBookingStart["mine"],
    code: null,
    renew: false,
    found: (found ?? null) as MyBookingStart["found"],
    via: found ? "link" : null,
    refused: null,
    ...rest,
  };
}
