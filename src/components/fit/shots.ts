import customer from "@/assets/for-venues/customer.webp";
import customerSheet from "@/assets/for-venues/customer-sheet.webp";
import customerBooking from "@/assets/for-venues/customer-booking.webp";
import desk from "@/assets/for-venues/desk.webp";
import deskSchedule from "@/assets/for-venues/desk-schedule.webp";
import deskCounter from "@/assets/for-venues/desk-counter.webp";
import deskCashup from "@/assets/for-venues/desk-cashup.webp";
import ownerPrices from "@/assets/for-venues/owner-prices.webp";
import owner from "@/assets/for-venues/owner.webp";
import ownerOccupancy from "@/assets/for-venues/owner-occupancy.webp";
import type { RealScreen } from "@/lib/guide/public/model";

/**
 * The sales page's screenshots: real screens of this application at a demo venue whose customers, numbers and bookings
 * are invented (`lib/demo.ts`, the demo fortnight), taken by `scripts/for-venues-shots.mjs`. Bundled with the build,
 * so they are served from it with the rest of its files. Never a screen of a real venue. One for each of
 * `REAL_SCREENS` (`lib/guide/public/model.ts`), whose words are `fv.walk.<name>.*`.
 */
export interface Shot {
  src: string;
  width: number;
  height: number;
}

type Imported = string | Shot;
// A bundler gives the image's size with its address; a test runner may give the address alone.
const of = (i: Imported, width = 1280, height = 800): Shot => (typeof i === "string" ? { src: i, width, height } : { src: i.src, width: i.width, height: i.height });

export const SHOTS: Record<RealScreen, Shot> = {
  customer: of(customer as Imported),
  "customer-sheet": of(customerSheet as Imported),
  "customer-booking": of(customerBooking as Imported),
  desk: of(desk as Imported),
  "desk-schedule": of(deskSchedule as Imported),
  "desk-counter": of(deskCounter as Imported),
  "desk-cashup": of(deskCashup as Imported),
  "owner-prices": of(ownerPrices as Imported),
  owner: of(owner as Imported),
  "owner-occupancy": of(ownerOccupancy as Imported),
};
export type ShotName = RealScreen;
