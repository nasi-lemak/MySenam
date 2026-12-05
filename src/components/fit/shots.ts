import customer from "@/assets/for-venues/customer.webp";
import desk from "@/assets/for-venues/desk.webp";
import owner from "@/assets/for-venues/owner.webp";

/**
 * The sales page's screenshots: real screens of this application at a demo venue whose customers, numbers and bookings
 * are invented (`lib/demo.ts`, the demo fortnight), taken by `scripts/for-venues-shots.mjs`. Bundled with the build,
 * so they are served from it with the rest of its files. Never a screen of a real venue.
 */
export interface Shot {
  src: string;
  width: number;
  height: number;
}

type Imported = string | Shot;
// A bundler gives the image's size with its address; a test runner may give the address alone.
const of = (i: Imported, width: number, height: number): Shot => (typeof i === "string" ? { src: i, width, height } : { src: i.src, width: i.width, height: i.height });

export const SHOTS = {
  customer: of(customer as Imported, 1280, 800),
  desk: of(desk as Imported, 1280, 800),
  owner: of(owner as Imported, 1280, 800),
} as const;
export type ShotName = keyof typeof SHOTS;
