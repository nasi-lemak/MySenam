import { randomBytes } from "node:crypto";
import { getDb, withTransaction } from "./db";
import { getAvailability, createPromoCode, promoById } from "./store";
import { LISTED_PUBLICLY } from "./listing";
import { addDays, installZone, isBookableDate, isValidDateString, todayISO } from "./time";
import { instantOf } from "./interval";
import { peakRules } from "./peak";
import { policiesFor } from "./booking-policy";
import { priceBooking } from "./pricing";
import { releaseExpiredHolds } from "./holds";
import { venueDemandBand, type DemandBand } from "./court-fill-demand";
import { offPeakFor } from "./court-fill-redeem";
import {
  bookableSpans, courtMinutes, FILL_BOUNDS, FILL_DEFAULTS, fillTotals, mostAtOnce, offerLength, openSpans, takesLength,
  type FillSettings, type OfferOutcome, type Span,
} from "./court-fill-capacity";
import { canAccessVenue, type Admin } from "./admin-auth";
import { logAction } from "./activity";
import { isMarketplace } from "./mode";
import { MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS, type CourtAvailability, type Sport } from "./types";
import { promoOutcomes } from "./demand-report";

/** Why an hour with free courts cannot be given an offer now. */
export type FillBlocked = "offered" | "peak" | "lastMinute" | "soon" | "noPrice";

/**
 * One hour on the hour: the bookings of the offer's length that could be made from it now, never two courts sharing a
 * space at once, and the cheapest of them as a customer would be charged.
 */
export interface FillSlot {
  startMin: number;
  /** The end of the offer's booking: an hour, or the shortest booking of an hour or more the courts take (90 for padel). */
  endMin: number;
  /** Ordinary courts that could be booked for it at the same time now (a pitch and its halves count as the halves). */
  freeCourts: number;
  /** The cheapest of them and what a customer is charged for it there now, as the quote prices it (lights, fees, a minimum charge in). */
  courtName: string | null;
  total: number | null;
  /** The part of that price a code comes off: the court time, never lights or fees. */
  discountable: number | null;
  offPeak: boolean;
  blocked: FillBlocked | null;
  offer: { code: string; used: number; limit: number | null; status: string; percent: number } | null;
}

export interface FillReport {
  venueId: number; sport: string; date: string; area: string;
  /** The consented demand band (null: under ten, none, or `demandWithheld`). */
  demand: DemandBand;
  /** The venue's demand readings for the day are used up (`courtFillDemand`): the band is not read, the hours are. */
  demandWithheld: boolean;
  slots: FillSlot[];
  /** The day's unused court-hours that could still be booked, and the open ones, on the same ordinary courts, no space counted twice. */
  freeCourtHours: number;
  openCourtHours: number;
  /** False when the date is past how far ahead the venue takes bookings: nothing on it can be booked yet. */
  bookable: boolean;
  settings: FillSettings;
}

export function fillDateAllowed(date: string, today: string): boolean {
  return isValidDateString(date) && addDays(date, 0) === date && date >= today && date <= addDays(today, 6);
}

/** The most courts one scan reads, so a venue that imports a very large inventory stays a bounded read. */
const MOST_COURTS = 100;

/** A venue's own limits for its offers, or the defaults. */
export async function fillSettings(venueId: number): Promise<FillSettings> {
  const row = await getDb().prepare("SELECT max_percent, max_uses, lead_minutes FROM court_fill_settings WHERE venue_id = ?").get(venueId) as
    { max_percent: number; max_uses: number; lead_minutes: number } | undefined;
  return row ? { maxPercent: Number(row.max_percent), maxUses: Number(row.max_uses), leadMinutes: Number(row.lead_minutes) } : { ...FILL_DEFAULTS };
}

/** A manager sets the venue's limits, inside the system's bounds (checked by `readFillSettings` and the table's own checks); logged. */
export async function saveFillSettings(admin: Admin, venueId: number, settings: FillSettings): Promise<boolean> {
  if (!isMarketplace() || admin.role !== "manager" || !canAccessVenue(admin, venueId)) return false;
  await getDb().prepare(`
    INSERT INTO court_fill_settings (venue_id, max_percent, max_uses, lead_minutes, updated_by) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (venue_id) DO UPDATE SET max_percent = excluded.max_percent, max_uses = excluded.max_uses,
      lead_minutes = excluded.lead_minutes, updated_by = excluded.updated_by, updated_at = now()
  `).run(venueId, settings.maxPercent, settings.maxUses, settings.leadMinutes, admin.id);
  await logAction(admin, { venueId, action: "settings.changed", detail: `Fill My Empty Courts · up to ${settings.maxPercent}% · ${settings.maxUses} bookings an offer · ${settings.leadMinutes / 60} h ahead` });
  return true;
}

async function venueFor(admin: Admin, venueId: number, sport: string, date: string) {
  if (!isMarketplace() || admin.role !== "manager" || !canAccessVenue(admin, venueId)) return null;
  // One activity, always: no sport is no bucket (the board would read every activity together).
  if (typeof sport !== "string" || sport.trim() === "") return null;
  const row = await getDb().prepare(`SELECT v.area, v.time_zone, v.book_ahead_days FROM venues v WHERE v.id = ? AND ${LISTED_PUBLICLY} AND v.access = 'public'`)
    .get(venueId) as { area: string; time_zone: string | null; book_ahead_days: number | null } | undefined;
  if (!row) return null;
  const zone = row.time_zone ?? installZone();
  if (!fillDateAllowed(date, todayISO(zone))) return null;
  const courts = await getAvailability(venueId, date, sport as Sport);
  if (courts.length === 0 || courts.length > MOST_COURTS) return null;
  return { area: row.area, zone, ahead: Math.min(row.book_ahead_days ?? MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS), courts };
}

/** A court a promotion for an empty hour is about: held whole, staffed, bookable by anybody by time. */
function ordinary(a: CourtAvailability): boolean {
  return a.court.capacity === 1 && !a.court.perPlayer && !a.court.unmanned && !a.policy.needs && !a.policy.gameMinutes && !a.policy.laneOnArrival;
}

/** The spaces each court takes (`court_spaces`): two courts sharing one are never booked at the same time. */
async function spacesOf(courtIds: number[]): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>(courtIds.map((id) => [id, []]));
  if (courtIds.length === 0) return out;
  const rows = await getDb().prepare(`SELECT court_id, space_id FROM court_spaces WHERE court_id IN (${courtIds.map(() => "?").join(",")})`)
    .all(...courtIds) as { court_id: number; space_id: number }[];
  for (const r of rows) out.get(Number(r.court_id))!.push(Number(r.space_id));
  return out;
}

const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/** The day read once: the board, the courts' spaces, prices and peak hours, for the report and for an approval. */
async function readDay(scope: NonNullable<Awaited<ReturnType<typeof venueFor>>>, venueId: number, sport: string, date: string) {
  const { zone, ahead, courts } = scope;
  const plain = courts.filter(ordinary);
  const [rules, spaces, policies, settings, offers] = await Promise.all([
    peakRules(venueId),
    spacesOf(plain.map((a) => a.court.id)),
    policiesFor(plain.map((a) => a.court), date),
    fillSettings(venueId),
    getDb().prepare("SELECT start_min, promo_id FROM court_fill_offers WHERE venue_id = ? AND sport = ? AND play_date = ? ORDER BY start_min").all(venueId, sport, date) as Promise<{ start_min: number; promo_id: number }[]>,
  ]);
  const now = Date.now();
  const bookable = isBookableDate(date, zone, ahead);
  /** What a customer is charged for this court and time now, as the quote prices it for anybody. */
  const price = (a: CourtAvailability, span: Span) => {
    const q = priceBooking({ court: a.court, date, span, member: false, rules, pricing: policies.get(a.court.id)?.pricing, at: now });
    return { total: q.total, court: q.court };
  };
  return { plain, rules, spaces, settings, offers, now, bookable, price, zone };
}

type Day = Awaited<ReturnType<typeof readDay>>;

/** The offer one hour could have: its length, the courts that could take it at once, and why not, where it cannot. */
function hourOffer(day: Day, date: string, start: number) {
  // The length: the shortest booking of an hour or more each court takes from here; where courts differ, the one
  // most of them can be booked for at once (the shorter on a tie).
  const lengths = new Set<number>();
  for (const a of day.plain) {
    const s = a.starts.find((x) => x.minute === start);
    const l = s ? offerLength(s, a.policy) : null;
    if (l !== null) lengths.add(l);
  }
  let best: { end: number; takers: CourtAvailability[]; free: number } | null = null;
  for (const l of [...lengths].sort((x, y) => x - y)) {
    const takers = day.plain.filter((a) => { const s = a.starts.find((x) => x.minute === start); return !!s && takesLength(s, a.policy, l); });
    const free = mostAtOnce(takers.map((a) => a.court.id), day.spaces);
    if (!best || free > best.free) best = { end: start + l, takers, free };
  }
  return best;
}

function slotFor(day: Day, date: string, start: number): FillSlot | null {
  const best = hourOffer(day, date, start);
  if (!best || best.free === 0) return null;
  const span = { start, end: best.end };
  let cheapest: { name: string; total: number; court: number } | null = null;
  for (const a of best.takers) {
    const p = day.price(a, span);
    if (p.total > 0 && p.court > 0 && (cheapest === null || p.total < cheapest.total)) cheapest = { name: a.court.name, ...p };
  }
  // Off-peak on every court that could take it, each by its own peak hours on the day.
  const offPeak = best.takers.every((a) => offPeakFor(a.court, date, day.rules, span));
  const lastMinute = best.takers.some((a) => a.slots.some((c) => c.minute >= span.start && c.minute < span.end && (c.lastMinute ?? 0) > 0));
  const soon = instantOf(date, start, day.zone).getTime() - day.now < day.settings.leadMinutes * 60_000;
  const offered = day.offers.some((o) => o.start_min === start);
  const blocked: FillBlocked | null = offered ? "offered" : !offPeak ? "peak" : lastMinute ? "lastMinute" : soon ? "soon" : cheapest === null ? "noPrice" : null;
  return {
    startMin: start, endMin: best.end, freeCourts: best.free,
    courtName: cheapest?.name ?? null, total: cheapest ? Math.round(cheapest.total * 100) / 100 : null,
    discountable: cheapest ? Math.round(cheapest.court * 100) / 100 : null,
    offPeak, blocked, offer: null,
  };
}

/**
 * The day's empty hours for one activity at one venue, read from the booking board itself (`getAvailability`, the
 * grid customers book from: opening hours, hours from a date and for one date, outages, blocks, competitions' and
 * classes' time, holds, linked courts, notice, rosters and each court's booking rules), with the consented demand
 * band for the venue's area (`withDemand`, the route's to decide by its limit). Nothing is held, priced differently or sent.
 */
export async function courtFillReport(admin: Admin, venueId: number, sport: string, date: string, withDemand = true): Promise<FillReport | null> {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return null;
  const day = await readDay(scope, venueId, sport, date);
  const demand = withDemand ? await venueDemandBand(scope.area, sport, date, scope.zone) : null;
  const open = new Map(day.plain.map((a) => [a.court.id, openSpans(a.slots, a.grid)]));
  const free = new Map(day.plain.map((a) => [a.court.id, day.bookable ? bookableSpans(a.starts) : []]));
  const slots: FillSlot[] = [];
  if (day.bookable) for (let start = 0; start <= 23 * 60; start += 60) {
    const s = slotFor(day, date, start);
    if (s) slots.push(s);
  }
  // Tag free hours with an offer already approved; the history keeps the hours that have since sold.
  for (const o of day.offers) {
    const s = slots.find((x) => x.startMin === o.start_min);
    if (!s) continue;
    const promo = await promoById(o.promo_id);
    if (promo) s.offer = { code: promo.code, used: Number(promo.used), limit: promo.maxUses, status: promo.status, percent: promo.value };
  }
  return {
    venueId, sport, date, area: scope.area, demand, demandWithheld: !withDemand, slots,
    freeCourtHours: hours(courtMinutes(free, day.spaces)), openCourtHours: hours(courtMinutes(open, day.spaces)),
    bookable: day.bookable, settings: day.settings,
  };
}

/** The venue's offers of the last 30 days and the next week (100 at most), with what came of each, and their totals. */
export async function courtFillOffers(admin: Admin, venueId: number, sport: string, date: string) {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return { offers: [], totals: fillTotals([]) };
  const today = todayISO(scope.zone);
  const db = getDb();
  const rows = await db.prepare(`
    SELECT f.sport, f.play_date, f.start_min, f.end_min, f.promo_id, p.code, p.value, p.max_uses, p.status,
           (SELECT COUNT(*) FROM promo_uses u WHERE u.promo_id = p.id)::int AS used
      FROM court_fill_offers f JOIN promo_codes p ON p.id = f.promo_id
     WHERE f.venue_id = ? AND f.play_date BETWEEN ? AND ?
     ORDER BY f.play_date DESC, f.start_min LIMIT 100
  `).all(venueId, addDays(today, -30), addDays(today, 6)) as {
    sport: string; play_date: string; start_min: number; end_min: number | null; promo_id: number; code: string; value: number; max_uses: number | null; status: string; used: number;
  }[];
  const ids = rows.map((r) => r.promo_id);
  // What each offer's code came to, as the period report's promotions count it (lib/demand-report.ts): one query for all.
  const outcomes = await promoOutcomes(venueId, ids);
  // Sent: the venue's own emails (to those who agreed to hear from it) that carried the code, one query for all.
  const sent = ids.length === 0 ? [] : await db.prepare(`
    SELECT p.id AS promo_id, COUNT(m.id)::int AS emails, COALESCE(SUM(m.recipients), 0)::int AS recipients
      FROM promo_codes p JOIN marketing_campaigns m ON m.venue_id = ?
       AND (strpos(upper(m.body), upper(p.code)) > 0 OR strpos(upper(m.subject), upper(p.code)) > 0)
     WHERE p.id IN (${ids.map(() => "?").join(",")}) GROUP BY p.id
  `).all(venueId, ...ids) as { promo_id: number; emails: number; recipients: number }[];
  const offers = rows.map((r) => {
    const a = outcomes.get(r.promo_id) ?? { bookings: 0, discount: 0, bookedValue: 0 };
    const s = sent.find((x) => Number(x.promo_id) === r.promo_id);
    return {
      date: r.play_date, sport: r.sport, startMin: r.start_min, endMin: r.end_min ?? r.start_min + 60, code: r.code, percent: Number(r.value),
      used: Number(r.used), limit: r.max_uses, status: r.status,
      emails: Number(s?.emails ?? 0), recipients: Number(s?.recipients ?? 0),
      confirmedBookings: a.bookings, bookingValue: a.bookedValue, discountGiven: a.discount,
    };
  });
  const totals = fillTotals(offers.map((o): OfferOutcome => ({ emails: o.emails, recipients: o.recipients, bookings: o.confirmedBookings, charged: o.bookingValue, discount: o.discountGiven })));
  return { offers, totals };
}

/** Why an approval was refused: the hour as it stands now, said to the manager with what changed. */
export type FillRefusal = "percent" | "taken" | "offered" | "peak" | "lastMinute" | "soon" | "noPrice" | "priceChanged";
export type FillApproval =
  | { ok: true; code: string; maxUses: number; endMin: number }
  | { ok: false; reason: FillRefusal; total?: number | null; maxPercent?: number };

/**
 * An explicit manager approval of one existing promo code (`createPromoCode`, checked at checkout like any other):
 * this activity at this venue, exactly that date and the offer's time, one booking per customer, never with another
 * discount, and good for as many bookings as courts are free when it is approved, up to the venue's own limit. Every
 * condition is read again under the venue's lock, and a refusal says which changed. Each eligible court's price of the
 * court time is kept, so that redeeming the code is checked against it (lib/court-fill-redeem.ts). Never a change to
 * base rates, a hold or a campaign. Null: not this manager's to approve.
 */
export async function approveFillOffer(admin: Admin, input: { venueId: number; sport: string; date: string; startMin: number; percent: number; expectedTotal: number }): Promise<FillApproval | null> {
  if (!Number.isInteger(input.startMin) || input.startMin < 0 || input.startMin > 1380 || input.startMin % 60 !== 0 ||
      !Number.isFinite(input.expectedTotal) || input.expectedTotal <= 0) return null;
  if (!await venueFor(admin, input.venueId, input.sport, input.date)) return null;
  await releaseExpiredHolds();
  return withTransaction(async (): Promise<FillApproval | null> => {
    const db = getDb();
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(input.venueId);
    // Read again under the venue's lock: the board, the prices, the peak hours and the venue's own limits as they are now.
    const scope = await venueFor(admin, input.venueId, input.sport, input.date);
    if (!scope) return null;
    const day = await readDay(scope, input.venueId, input.sport, input.date);
    if (!Number.isInteger(input.percent) || input.percent < FILL_BOUNDS.percent.min || input.percent > day.settings.maxPercent)
      return { ok: false, reason: "percent", maxPercent: day.settings.maxPercent };
    const slot = day.bookable ? slotFor(day, input.date, input.startMin) : null;
    if (!slot) return { ok: false, reason: "taken" };
    if (slot.blocked) return { ok: false, reason: slot.blocked, total: slot.total };
    if (Math.round(slot.total! * 100) !== Math.round(input.expectedTotal * 100)) return { ok: false, reason: "priceChanged", total: slot.total };
    const span = { start: slot.startMin, end: slot.endMin };
    // Every ordinary court of the activity off-peak then, at its price of the court time now: the courts the code is
    // good on, whichever of them is free when a customer books (one booked now may be cancelled).
    const approved: Record<string, number> = {};
    for (const a of day.plain) {
      if (!offPeakFor(a.court, input.date, day.rules, span)) continue;
      const p = day.price(a, span);
      if (p.court > 0) approved[String(a.court.id)] = Math.round(p.court * 100) / 100;
    }
    const maxUses = Math.min(slot.freeCourts, day.settings.maxUses);
    const made = await createPromoCode({ venueId: input.venueId, sport: input.sport as Sport, code: "FILL-" + randomBytes(6).toString("hex").toUpperCase(),
      description: "Fill My Empty Courts", kind: "percent", value: input.percent, minHours: 1,
      validFrom: input.date, validTo: input.date, fromMin: span.start, untilMin: span.end,
      maxUses, maxPerCustomer: 1, combinable: false, adminId: admin.id });
    if (!made.ok) return null;
    await db.prepare(`INSERT INTO court_fill_offers (venue_id, sport, play_date, start_min, end_min, percent, approved_prices, approved_by, promo_id)
      VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)`).run(input.venueId, input.sport, input.date, span.start, span.end, input.percent, JSON.stringify(approved), admin.id, made.promo.id);
    await logAction(admin, { venueId: input.venueId, action: "promo.created", detail: made.promo.code + " · Fill My Empty Courts · " + input.date + " · " + span.start + "–" + span.end + " · " + input.percent + "% · " + maxUses + " uses" });
    return { ok: true, code: made.promo.code, maxUses, endMin: span.end };
  });
}
