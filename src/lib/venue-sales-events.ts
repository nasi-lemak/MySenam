import { BUSINESS_TYPE_IDS, type BusinessTypeId } from "./guide/business-types";

/**
 * What the venue sales pages count, and nothing else (ADR 0100,
 * docs/features/venue-guide.md#counting-the-sales-page): each event with the
 * fixed list of subjects it may be counted under. A count of anything not
 * listed here is refused, so the table can only ever hold these words.
 *
 * Browser-safe: no database. The counting itself is
 * `src/lib/venue-sales-counts.ts`.
 */

/** The calls to action on the sales pages, each marked `data-count="cta:<id>"` where it is drawn. */
export const SALES_CTAS = [
  /** The hero's *Set up your venue for free* (`/list-your-venue`). */
  "hero-setup",
  /** The hero's *See how it fits your venue* (`#fit-picker`). */
  "hero-fit",
  /** The picker's *Show how it fits* (the form asking the page again). */
  "picker-submit",
  /** One of the thirteen industry guides under the picker. */
  "industry-guide",
  /** A choice's or a type page's *Apply* / *Set up*, carrying the choice to the form. */
  "result-apply",
  /** A choice's or a type page's link to the full prices. */
  "result-pricing",
  /** *Full pricing and terms* under the pricing preview. */
  "pricing-full",
  /** *Ready when you are*: set up. */
  "final-setup",
  /** *Ready when you are*: see the prices. */
  "final-pricing",
  /** A type page's *Combine with other kinds*. */
  "type-combine",
  /** A type page's *All kinds of business*. */
  "type-all",
  /** The hero's *Try a sample venue* (`#interactive-demo`). */
  "hero-demo",
  /** The sample venue's own *Set up a draft venue* (`/list-your-venue`). */
  "demo-setup",
] as const;
export type SalesCta = (typeof SALES_CTAS)[number];

/** A choice of activities alone, with no kind of business: still a fit result shown. */
export const ACTIVITIES_ONLY = "activities-only";

export const SALES_EVENTS = {
  /** A sales page opened: `/for-venues`, or the page of one kind of business. */
  view: ["for-venues", ...BUSINESS_TYPE_IDS],
  /** A call to action clicked. */
  cta: SALES_CTAS,
  /** A fit result shown on `/for-venues`: once for each kind of business chosen, or once with activities alone. */
  fit: [...BUSINESS_TYPE_IDS, ACTIVITIES_ONLY],
  /** The application form opened with a choice carried from the sales pages (`/list-your-venue?fit=…`). */
  "register-start": ["fit"],
  /** A venue application made: with a choice carried from the sales pages, or without one. */
  "register-done": ["fit", "plain"],
} as const satisfies Record<string, readonly string[]>;

export type SalesEvent = keyof typeof SALES_EVENTS;
export const SALES_EVENT_NAMES = Object.keys(SALES_EVENTS) as SalesEvent[];

/** Whether this event and subject is one the pages count. */
export function isSalesCount(event: unknown, subject: unknown): event is SalesEvent {
  if (typeof event !== "string" || typeof subject !== "string" || !Object.hasOwn(SALES_EVENTS, event)) return false;
  return (SALES_EVENTS[event as SalesEvent] as readonly string[]).includes(subject);
}

/** The attribute a call to action carries for the page's one click listener (`SalesCount`). */
export const ctaCount = (id: SalesCta): string => `cta:${id}`;

/** What a sales page counts as it is shown: the page, and on `/for-venues` with a choice, each kind chosen (or the activities alone). */
export function pageCounts(
  page: "for-venues" | BusinessTypeId,
  chosen?: { types: readonly BusinessTypeId[]; activities: readonly string[] }
): { event: SalesEvent; subject: string }[] {
  const out: { event: SalesEvent; subject: string }[] = [{ event: "view", subject: page }];
  if (chosen && chosen.types.length > 0) for (const id of chosen.types) out.push({ event: "fit", subject: id });
  else if (chosen && chosen.activities.length > 0) out.push({ event: "fit", subject: ACTIVITIES_ONLY });
  return out;
}
