import { getDb } from "./db";
import { getCourt } from "./store";
import { courtFor } from "./court-activities";
import { refuse } from "./entitlements";
import { peakRules } from "./peak";
import { ratesOn } from "./pricing";
import { forCourt, peakWindow, type PeakRules } from "./time";
import type { Court, Refusal, Sport } from "./types";

/** Whether a court's time from `span.start` to `span.end` is off-peak on `date`, by its own peak hours then (ADR 0027, migration 0382). */
export function offPeakFor(court: Court, date: string, rules: PeakRules, span: { start: number; end: number }): boolean {
  const w = peakWindow(date, forCourt(rules, ratesOn(court, date)));
  return w.from >= w.until || span.end <= w.from || span.start >= w.until;
}

/**
 * A Fill My Empty Courts code checked again when a customer uses it (ADR 0113), beside every check any code has
 * (`quotePromo`, and again in `applyPromo`'s claim): its date, time, uses and one per customer are the code's own.
 * Here, what the manager approved it on: court time on one of the courts it was approved for (never a class place,
 * a coached lane or a court sold by the place), still off-peak there by the peak hours now, and at no more than the
 * court time cost there when it was approved. A price that went down takes the code's percent off the lower price;
 * one that went up, or an hour made peak since, refuses the code and says why, and the booking is then refused
 * with the price now rather than charged quietly (lib/booking-discounts.ts `priceRefusal`). Null: not such a code,
 * or one approved before migration 0500, which kept nothing to check against.
 */
export async function fillRedeemRefusal(
  promo: { id: number; code: string },
  input: { courtId?: number; sport: Sport; date: string; startMin?: number; endMin?: number; price: number }
): Promise<Refusal | null> {
  if (!promo.code.startsWith("FILL-")) return null;
  const row = await getDb().prepare("SELECT venue_id, sport, start_min, end_min, approved_prices FROM court_fill_offers WHERE promo_id = ?").get(promo.id) as
    { venue_id: number; sport: string; start_min: number; end_min: number | null; approved_prices: string | Record<string, number> | null } | undefined;
  if (!row || row.approved_prices === null || row.end_min === null) return null;
  if (input.courtId === undefined) return refuse("FILL_COURT_TIME_ONLY");
  const prices = (typeof row.approved_prices === "string" ? JSON.parse(row.approved_prices) : row.approved_prices) as Record<string, number>;
  const approved = prices[String(input.courtId)];
  const found = approved === undefined ? null : await getCourt(input.courtId);
  if (approved === undefined || !found || found.venueId !== Number(row.venue_id)) return refuse("FILL_OTHER_COURT");
  const span = { start: input.startMin ?? Number(row.start_min), end: input.endMin ?? Number(row.end_min) };
  if (!offPeakFor(courtFor(found, row.sport as Sport), input.date, await peakRules(Number(row.venue_id)), span)) return refuse("FILL_NOW_PEAK");
  if (Math.round(input.price * 100) > Math.round(Number(approved) * 100)) return refuse("FILL_PRICE_ROSE", { amount: Number(approved).toFixed(2) });
  return null;
}
