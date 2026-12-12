import { getDb } from "./db";
import { courtFor, courtOffers } from "./court-activities";
import { soldByGame } from "./booking-rules";
import { peakRules } from "./peak";
import { pricedByQuantity, ratesOn } from "./pricing";
import { addDays, dayOfWeek, forCourt, isPeakMinute, isValidDateString } from "./time";
import { activityName } from "./activity-registry";
import { courtDay, getCourt, quoteBooking } from "./store";
import type { Sport } from "./types";

/**
 * What a customer pays for an hour on one court, for each hour of a week:
 * the public price and the member price, priced by `quoteBooking`, the
 * function the quote (`GET /api/quote`), the booking form and every booking
 * price by, so the grid cannot disagree with checkout
 * (docs/features/pricing.md#a-weeks-prices). Read-only: nothing is booked or
 * claimed. Each date at the rates, hours and peak rules set for it (rates
 * from a date included); last-minute prices, concessions, codes and a tier's
 * percentage are left out, since they depend on who books and when.
 */

export const GRID_DAYS = 7;

export interface PriceCell {
  /** The court time of an hour from this row's start, at the public price. */
  public: number;
  /** The same for a member at the member rate; null where it is no lower. */
  member: number | null;
  peak: boolean;
}

export interface PriceGrid {
  courtId: number;
  courtName: string;
  sport: Sport;
  /** Priced per player or per place (for one), rather than for the court. */
  per: "player" | "place" | null;
  /** Setup and cleanup fees each booking adds, apart from the time (as the booking form shows them). */
  fees: number;
  /** A member price anywhere in the week. */
  members: boolean;
  days: { date: string; weekday: number; closed: boolean; holiday: string | null }[];
  /** Minutes of the day each row starts (an hour each), from the earliest opening of the week. */
  rows: { start: number; cells: (PriceCell | null)[] }[];
}

export type PriceGridResult = { ok: true; grid: PriceGrid } | { ok: false; error: string };

export async function priceGrid(input: { courtId: number; sport?: Sport; from: string }): Promise<PriceGridResult> {
  if (!isValidDateString(input.from)) return { ok: false, error: "Invalid date. Use YYYY-MM-DD." };
  const found = await getCourt(input.courtId);
  if (!found) return { ok: false, error: "Court not found." };
  if (input.sport !== undefined && !courtOffers(found, input.sport)) return { ok: false, error: `This court is not booked for ${activityName(input.sport)}.` };
  const court = courtFor(found, input.sport ?? found.sport);
  const rules = await peakRules(court.venueId);
  // Peak on each date as the court's own windows then say: a set of rates from a date may carry them (lib/pricing.ts `ratesOn`).
  const peakFor = (date: string) => forCourt(rules, ratesOn(court, date));
  const dates = Array.from({ length: GRID_DAYS }, (_, i) => addDays(input.from, i));
  const days = await Promise.all(dates.map((date) => courtDay(court, date)));
  if (days.some((d) => soldByGame(d.policy))) return { ok: false, error: "This is sold by the game, not by the hour, so it has no hourly prices to show." };
  const named = (await getDb()
    .prepare(`SELECT date, name FROM venue_holidays WHERE venue_id = ? AND date >= ? AND date <= ?`)
    .all(court.venueId, dates[0], dates[dates.length - 1])) as { date: string; name: string }[];

  const open = days.filter((d) => !d.closed && d.closeMin > d.openMin);
  const first = open.length > 0 ? Math.min(...open.map((d) => d.openMin)) : 0;
  const last = open.length > 0 ? Math.max(...open.map((d) => d.closeMin)) : 0;
  let fees = 0;
  let members = false;
  const rows: PriceGrid["rows"] = [];
  for (let start = first; start + 60 <= last; start += 60) {
    const span = { start, end: start + 60 };
    const cells = days.map((day, i): PriceCell | null => {
      if (day.closed || start < day.openMin || span.end > day.closeMin) return null;
      // No `at`: the price of the time itself, not a last-minute price for booking it now.
      const plain = quoteBooking(court, day.policy, dates[i], span, false, rules, undefined, 1, null);
      const member = quoteBooking(court, day.policy, dates[i], span, true, rules, undefined, 1, null);
      fees = Math.max(fees, plain.fees);
      const lower = member.court < plain.court - 0.0001;
      if (lower) members = true;
      return { public: plain.court, member: lower ? member.court : null, peak: isPeakMinute(dates[i], start, peakFor(dates[i])) || isPeakMinute(dates[i], span.end - 1, peakFor(dates[i])) };
    });
    rows.push({ start, cells });
  }
  return {
    ok: true,
    grid: {
      courtId: court.id,
      courtName: court.name,
      sport: court.sport,
      per: pricedByQuantity(court) ? (court.capacity > 1 ? "place" : "player") : null,
      fees,
      members,
      days: days.map((d, i) => ({
        date: dates[i],
        weekday: dayOfWeek(dates[i]),
        closed: d.closed,
        holiday: rules.holidays.includes(dates[i]) ? (named.find((h) => h.date === dates[i])?.name ?? "") : null,
      })),
      rows,
    },
  };
}
