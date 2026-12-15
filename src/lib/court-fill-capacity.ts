import { promoDiscount } from "./promo-math";
import type { PublicPolicy, SlotInfo, StartOption } from "./types";

/**
 * Fill My Empty Courts' arithmetic (docs/features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour,
 * ADR 0113), apart from the database so that each rule is tested on its own: unused court-hours from what the booking
 * board says may still be booked, never two courts sharing a space at once; the length an offer is for; a venue's
 * limits within the system's bounds; and what the offers came to. Browser-safe.
 */

export interface Span { start: number; end: number }

/** Merged, sorted, without empty spans. */
export function union(spans: readonly Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).map((s) => ({ ...s })).sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push(s);
  }
  return out;
}

/**
 * The time on a court a booking a customer could make now would cover: from each start the board offers (its hours,
 * notice, booking rules, buffers and whatever holds the court already applied by `startOptions`), as long as the
 * court's rules let a booking run from it. A gap shorter than the shortest booking, or between two starts, is not here.
 */
export function bookableSpans(starts: readonly StartOption[]): Span[] {
  return union(starts.map((s) => ({ start: s.minute, end: s.minute + s.maxLength })));
}

/** The time a court is open that day, by the board's columns: inside its hours, not closed by staff or out of service. */
export function openSpans(slots: readonly Pick<SlotInfo, "minute" | "outside" | "blocked">[], grid: number): Span[] {
  return union(slots.filter((c) => !c.outside && !c.blocked).map((c) => ({ start: c.minute, end: c.minute + grid })));
}

/**
 * The most of these courts that can be held at the same time: no two that share a space (a pitch and the courts on
 * its floor, two pitches over one court; `court_spaces`, the rows the database refuses a double booking by). Exact:
 * each group of courts that share spaces is small (one hall), and is searched whole.
 */
export function mostAtOnce(courts: readonly number[], spaces: ReadonlyMap<number, readonly number[]>): number {
  const ids = [...new Set(courts)];
  const adj = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]));
  const bySpace = new Map<number, number[]>();
  for (const id of ids) for (const s of spaces.get(id) ?? []) bySpace.set(s, [...(bySpace.get(s) ?? []), id]);
  for (const holders of bySpace.values())
    for (const a of holders) for (const b of holders) if (a !== b) adj.get(a)!.add(b);
  return largestApart(ids, adj);
}

function largestApart(nodes: number[], adj: Map<number, Set<number>>): number {
  if (nodes.length === 0) return 0;
  const left = new Set(nodes);
  const degree = (n: number) => { let d = 0; for (const x of adj.get(n)!) if (left.has(x)) d++; return d; };
  // A court with at most one neighbour left is always worth taking; the rest are branched on, the busiest first.
  let pick = -1;
  let most = -1;
  for (const n of nodes) {
    const d = degree(n);
    if (d <= 1) return 1 + largestApart(nodes.filter((x) => x !== n && !adj.get(n)!.has(x)), adj);
    if (d > most) { most = d; pick = n; }
  }
  return Math.max(
    largestApart(nodes.filter((x) => x !== pick), adj),
    1 + largestApart(nodes.filter((x) => x !== pick && !adj.get(pick)!.has(x)), adj)
  );
}

/**
 * Court-minutes in these spans, within `within` where given: at each moment, the most of the courts free then that
 * can be held at once (`mostAtOnce`), so a pitch and its halves free together count as the two halves, not three.
 */
export function courtMinutes(spansByCourt: ReadonlyMap<number, readonly Span[]>, spaces: ReadonlyMap<number, readonly number[]>, within?: Span): number {
  const clip = (s: Span): Span | null => {
    const c = within ? { start: Math.max(s.start, within.start), end: Math.min(s.end, within.end) } : s;
    return c.end > c.start ? c : null;
  };
  const clipped = new Map<number, Span[]>();
  for (const [id, spans] of spansByCourt) clipped.set(id, spans.map(clip).filter((s): s is Span => s !== null));
  const points = [...new Set([...clipped.values()].flat().flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b);
  const known = new Map<string, number>();
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const from = points[i];
    const to = points[i + 1];
    const free = [...clipped].filter(([, spans]) => spans.some((s) => s.start <= from && s.end >= to)).map(([id]) => id).sort((a, b) => a - b);
    if (free.length === 0) continue;
    const key = free.join(",");
    if (!known.has(key)) known.set(key, mostAtOnce(free, spaces));
    total += (to - from) * known.get(key)!;
  }
  return total;
}

/** The longest booking one offer may be for, as a promo code's shortest booking is a whole hour and its longest four. */
export const OFFER_SHORTEST = 60;
export const OFFER_LONGEST = 240;

/** The lengths a court's rules allow, shortest first. */
export function allowedLengths(policy: Pick<PublicPolicy, "lengths" | "minLength" | "maxLength" | "lengthStep">): number[] {
  if (policy.lengths && policy.lengths.length > 0) return [...policy.lengths].sort((a, b) => a - b);
  const step = Math.max(1, policy.lengthStep);
  const out: number[] = [];
  for (let l = Math.ceil(policy.minLength / step) * step; l <= policy.maxLength && out.length < 200; l += step) if (l > 0) out.push(l);
  return out;
}

/** Whether a booking of exactly `length` may start here, by the court's own lengths and what is free from the start. */
export function takesLength(start: StartOption, policy: PublicPolicy, length: number): boolean {
  if (start.lengths) return start.lengths.includes(length);
  return length <= start.maxLength && allowedLengths(policy).includes(length);
}

/** The shortest booking of at least an hour (and at most four) the court takes from this start, or null. */
export function offerLength(start: StartOption, policy: PublicPolicy): number | null {
  const lengths = start.lengths ?? allowedLengths(policy).filter((l) => l <= start.maxLength);
  return lengths.find((l) => l >= OFFER_SHORTEST && l <= OFFER_LONGEST) ?? null;
}

/**
 * What a customer pays with a code of `percent` on a slot charged `total`, of which `discountable` is court time: the
 * percent comes off the court time only, never lights or fees, worked out as checkout works a code out (`promoDiscount`).
 */
export function withCode(slot: { total: number | null; discountable: number | null }, percent: number): number | null {
  if (slot.total === null || slot.discountable === null) return null;
  return Math.round((slot.total - promoDiscount({ kind: "percent", value: percent }, slot.discountable)) * 100) / 100;
}

/** A venue's own limits for its offers. */
export interface FillSettings {
  /** The most a manager may take off, in percent. */
  maxPercent: number;
  /** The most bookings one offer is good for (never more than the courts free when it is approved). */
  maxUses: number;
  /** How long before its start, in minutes, an hour may still be given an offer. */
  leadMinutes: number;
}

/** The system's bounds and defaults: a venue chooses within them, never outside. */
export const FILL_BOUNDS = {
  percent: { min: 5, max: 30 },
  maxPercent: { min: 5, max: 30, default: 20 },
  maxUses: { min: 1, max: 20, default: 10 },
  leadMinutes: { min: 60, max: 2880, default: 180 },
} as const;

export const FILL_DEFAULTS: FillSettings = {
  maxPercent: FILL_BOUNDS.maxPercent.default,
  maxUses: FILL_BOUNDS.maxUses.default,
  leadMinutes: FILL_BOUNDS.leadMinutes.default,
};

/** A venue's limits as asked for, checked against the bounds: whole numbers inside them, lead time in whole hours. */
export function readFillSettings(input: { maxPercent?: unknown; maxUses?: unknown; leadHours?: unknown }): { ok: true; settings: FillSettings } | { ok: false; field: "maxPercent" | "maxUses" | "leadHours" } {
  const whole = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  const b = FILL_BOUNDS;
  if (!whole(input.maxPercent, b.maxPercent.min, b.maxPercent.max)) return { ok: false, field: "maxPercent" };
  if (!whole(input.maxUses, b.maxUses.min, b.maxUses.max)) return { ok: false, field: "maxUses" };
  if (!whole(input.leadHours, b.leadMinutes.min / 60, b.leadMinutes.max / 60)) return { ok: false, field: "leadHours" };
  return { ok: true, settings: { maxPercent: input.maxPercent as number, maxUses: input.maxUses as number, leadMinutes: (input.leadHours as number) * 60 } };
}

/**
 * The demand a venue may see (ADR 0113): distinct consenting accounts for its area, one activity and one date, as a
 * coarse band, nothing under ten. Fixed buckets that never overlap, so no two readings can be subtracted to a finer one.
 */
export const DEMAND_MIN_COHORT = 10;
export type DemandBand = "10–24" | "25–49" | "50+" | null;
export function demandBand(n: number): DemandBand {
  return n < DEMAND_MIN_COHORT ? null : n < 25 ? "10–24" : n < 50 ? "25–49" : "50+";
}

/** One offer's outcome as the history lists it. */
export interface OfferOutcome {
  /** Venue emails whose subject or text carried the code, and how many each went to (those who agreed to hear). */
  emails: number;
  recipients: number;
  /** Bookings that stand on the code, what they are charged after it (time added included) and what it took off. */
  bookings: number;
  charged: number;
  discount: number;
}

/**
 * What the offers came to together: how many were made, how many went out in a venue email, the bookings on them,
 * what those bookings are charged and what the codes took off. Not what they earned: a booking on a code might have
 * been made anyway at full price, and nothing here can tell.
 */
export function fillTotals(offers: readonly OfferOutcome[]) {
  const cents = (n: number) => Math.round(n * 100);
  const sum = (f: (o: OfferOutcome) => number) => offers.reduce((s, o) => s + f(o), 0);
  const charged = sum((o) => cents(o.charged)) / 100;
  const discount = sum((o) => cents(o.discount)) / 100;
  return {
    offers: offers.length,
    emailed: offers.filter((o) => o.emails > 0).length,
    redeemed: offers.filter((o) => o.bookings > 0).length,
    bookings: sum((o) => o.bookings),
    charged,
    discount,
    /** What the same bookings would have been charged without the codes. */
    beforeDiscount: (cents(charged) + cents(discount)) / 100,
  };
}
