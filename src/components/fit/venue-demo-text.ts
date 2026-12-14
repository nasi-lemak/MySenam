import type { Phrase, T } from "@/lib/i18n";

/** The sample venue's words, all in the dictionaries (`fv.demo.*`), handed to the client component as plain strings. */
const KEYS = [
  "title", "lead", "notice", "customer", "desk", "owner", "roles", "customerHelp", "deskHelp", "ownerHelp", "court", "free",
  "reserved", "paid", "arrived", "book", "pay", "arrive", "offer", "discount", "booked", "takings", "arrivals", "reset", "ready",
  "noscript", "updated", "lightsOn", "lightsOff", "occupancy",
] as const;

export type DemoText = Record<(typeof KEYS)[number], string>;

/** `{n}` in `court` is left for the component to fill per court. */
export function demoText(t: T): DemoText {
  return Object.fromEntries(KEYS.map((key) => [key, t(`fv.demo.${key}` as Phrase)])) as DemoText;
}
