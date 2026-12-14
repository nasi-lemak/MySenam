import { randomBytes } from "node:crypto";
import { getDb, withTransaction } from "./db";
import { getAvailability, createPromoCode, promoById } from "./store";
import { LISTED_PUBLICLY } from "./listing";
import { addDays, forCourt, isBookableDate, peakWindow, isValidDateString, todayISO } from "./time";
import { peakRules } from "./peak";
import { releaseExpiredHolds } from "./holds";
import { venueDemandBand, type DemandBand } from "./court-fill-demand";
import { canAccessVenue, type Admin } from "./admin-auth";
import { logAction } from "./activity";
import { isMarketplace } from "./mode";
import { MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS, type CourtAvailability, type PublicPolicy, type Sport, type StartOption } from "./types";

/** One hour on the hour: how many of the venue's ordinary courts for the activity are still free, and the cheapest of them. */
export interface FillSlot {
  startMin: number;
  /** Ordinary courts (held whole, staffed, no sign-off, not sold by the game or by lane) a one-hour booking could take now. */
  freeCourts: number;
  /** The cheapest of them and its price for the hour as the booking board prices it (mandatory lights in); null where the board's columns do not make up the hour. */
  courtName: string | null;
  total: number | null;
  offPeak: boolean;
  offer: { code: string; used: number; limit: number | null; status: string; percent: number } | null;
}
export interface FillReport {
  venueId: number; sport: string; date: string; area: string; demand: DemandBand; slots: FillSlot[];
  /** Free one-hour court slots on the hour, and the open ones of the same ordinary courts: the day's unused capacity, not a sample. */
  freeCourtHours: number;
  openCourtHours: number;
  /** False when the date is past how far ahead the venue takes bookings: nothing on it can be booked yet. */
  bookable: boolean;
}

export function fillDateAllowed(date: string, today: string): boolean {
  return isValidDateString(date) && addDays(date, 0) === date && date >= today && date <= addDays(today, 6);
}

/** The most courts one scan reads, so a venue that imports a very large inventory stays a bounded read. */
const MOST_COURTS = 100;

async function venueFor(admin: Admin, venueId: number, sport: string, date: string) {
  if (!isMarketplace() || admin.role !== "manager" || !canAccessVenue(admin, venueId)) return null;
  const row = await getDb().prepare(`SELECT v.area, v.time_zone, v.book_ahead_days FROM venues v WHERE v.id = ? AND ${LISTED_PUBLICLY} AND v.access = 'public'`)
    .get(venueId) as { area: string; time_zone: string | null; book_ahead_days: number | null } | undefined;
  if (!row) return null;
  const zone = row.time_zone ?? undefined;
  if (!fillDateAllowed(date, todayISO(zone))) return null;
  const courts = await getAvailability(venueId, date, sport as Sport);
  if (courts.length === 0 || courts.length > MOST_COURTS) return null;
  return { area: row.area, zone, ahead: Math.min(row.book_ahead_days ?? MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS), courts };
}

/** A court a promotion for an empty hour is about: held whole, staffed, bookable by anybody by time. */
function ordinary(a: CourtAvailability): boolean {
  return a.court.capacity === 1 && !a.court.perPlayer && !a.court.unmanned && !a.policy.needs && !a.policy.gameMinutes && !a.policy.laneOnArrival;
}

/** Whether a booking of exactly an hour may start here, by the court's own lengths (lib/store.ts `startOptions`). */
function takesAnHour(start: StartOption, policy: PublicPolicy): boolean {
  if (start.lengths) return start.lengths.includes(60);
  if (start.maxLength < 60) return false;
  if (policy.lengths) return policy.lengths.includes(60);
  const step = Math.max(1, policy.lengthStep);
  const first = Math.ceil(policy.minLength / step) * step;
  return 60 >= first && (60 - first) % step === 0;
}

/** The board's columns that make up the hour from `start`, or null where they do not tile it exactly. */
function hourCells(a: CourtAvailability, start: number) {
  const cells = a.slots.filter((s) => s.minute >= start && s.minute < start + 60);
  return cells.length > 0 && cells.length * a.grid === 60 && cells[0].minute === start ? cells : null;
}

/**
 * The day's empty hours for one activity at one venue, read from the booking board itself (`getAvailability`, the
 * grid customers book from: opening and special hours, outages, linked courts, holds, notice and rosters included),
 * with the consented demand band for the venue's area. Nothing is held, priced differently or sent.
 */
export async function courtFillReport(admin: Admin, venueId: number, sport: string, date: string): Promise<FillReport | null> {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return null;
  const { area, zone, ahead, courts } = scope;
  const [rules, demand, offers] = await Promise.all([
    peakRules(venueId),
    venueDemandBand(area, sport, date),
    getDb().prepare("SELECT start_min, promo_id FROM court_fill_offers WHERE venue_id = ? AND sport = ? AND play_date = ? ORDER BY start_min").all(venueId, sport, date) as Promise<{ start_min: number; promo_id: number }[]>,
  ]);
  const bookable = isBookableDate(date, zone, ahead);
  const plain = courts.filter(ordinary);
  const slots: FillSlot[] = [];
  let openCourtHours = 0;
  let freeCourtHours = 0;
  for (let start = 0; start <= 23 * 60; start += 60) {
    let free = 0;
    let best: { name: string; total: number } | null = null;
    for (const a of plain) {
      const cells = hourCells(a, start);
      if (cells && cells.every((c) => !c.outside && !c.blocked)) openCourtHours++;
      if (!bookable || !a.starts.some((s) => s.minute === start && takesAnHour(s, a.policy))) continue;
      free++;
      const total = cells ? Math.round(cells.reduce((sum, c) => sum + c.rate, 0) * 100) / 100 : null;
      if (total !== null && total > 0 && (best === null || total < best.total)) best = { name: a.court.name, total };
    }
    if (free === 0) continue;
    freeCourtHours += free;
    // A code is good on every court of the activity at the venue, so the hour is off-peak only where it is for all of them, each by its rates on the day.
    const offPeak = courts.every((a) => {
      const w = peakWindow(date, forCourt(rules, a.court));
      return w.from >= w.until || start + 60 <= w.from || start >= w.until;
    });
    slots.push({ startMin: start, freeCourts: free, courtName: best?.name ?? null, total: best?.total ?? null, offPeak, offer: null });
  }
  // Tag free hours with an offer already approved; the history below keeps the hours that have since sold.
  for (const o of offers) {
    const s = slots.find((x) => x.startMin === o.start_min);
    if (!s) continue;
    const promo = await promoById(o.promo_id);
    if (promo) s.offer = { code: promo.code, used: Number(promo.used), limit: promo.maxUses, status: promo.status, percent: promo.value };
  }
  return { venueId, sport, date, area, demand, slots, freeCourtHours, openCourtHours, bookable };
}

/** The venue's offers of the last 30 days and the next week (100 at most), with what was booked on each: one query. */
export async function courtFillOffers(admin: Admin, venueId: number, sport: string, date: string) {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return [];
  const today = todayISO(scope.zone);
  const rows = await getDb().prepare(`
    SELECT f.sport, f.play_date, f.start_min, p.code, p.value, p.max_uses, p.status,
           (SELECT COUNT(*) FROM promo_uses u WHERE u.promo_id = p.id)::int AS used,
           COALESCE(a.n, 0)::int AS n, COALESCE(a.value, 0)::float AS booked_value, COALESCE(a.discount, 0)::float AS discount
      FROM court_fill_offers f JOIN promo_codes p ON p.id = f.promo_id
      LEFT JOIN (
        SELECT u.promo_id, COUNT(*) AS n, SUM(b.total_price) AS value, SUM(u.discount) AS discount
          FROM promo_uses u JOIN bookings b ON b.id = u.booking_id JOIN courts c ON c.id = b.court_id
         WHERE c.venue_id = ? AND b.status = 'confirmed' AND b.hold_until IS NULL AND b.test IS NOT TRUE
         GROUP BY u.promo_id
      ) a ON a.promo_id = p.id
     WHERE f.venue_id = ? AND f.play_date BETWEEN ? AND ?
     ORDER BY f.play_date DESC, f.start_min LIMIT 100
  `).all(venueId, venueId, addDays(today, -30), addDays(today, 6)) as {
    sport: string; play_date: string; start_min: number; code: string; value: number; max_uses: number | null; status: string;
    used: number; n: number; booked_value: number; discount: number;
  }[];
  return rows.map((r) => ({ date: r.play_date, sport: r.sport, startMin: r.start_min, code: r.code, percent: Number(r.value), used: Number(r.used),
    limit: r.max_uses, status: r.status, confirmedBookings: Number(r.n), bookingValue: Number(r.booked_value), discountGiven: Number(r.discount) }));
}

/**
 * An explicit manager approval of one existing promo code (`createPromoCode`, checked at checkout like any other):
 * this activity at this venue, exactly that date and hour, one booking per customer, never with another discount,
 * and good for as many bookings as courts were free when it was approved. Never a change to base rates, a hold or a
 * campaign.
 */
export async function approveFillOffer(admin: Admin, input: { venueId: number; sport: string; date: string; startMin: number; percent: number; expectedTotal: number }) {
  if (!Number.isInteger(input.startMin) || input.startMin < 0 || input.startMin > 1380 || input.startMin % 60 !== 0 ||
      !Number.isInteger(input.percent) || input.percent < 5 || input.percent > 30 || !Number.isFinite(input.expectedTotal) || input.expectedTotal <= 0) return null;
  if (!await venueFor(admin, input.venueId, input.sport, input.date)) return null;
  await releaseExpiredHolds();
  return withTransaction(async () => {
    const db = getDb();
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(input.venueId);
    // Rechecked under the venue's lock: an hour still free, off-peak, at the price shown, and approved once.
    const report = await courtFillReport(admin, input.venueId, input.sport, input.date);
    const slot = report?.slots.find(s => s.startMin === input.startMin);
    if (!slot || !slot.offPeak || slot.offer || slot.total === null || Math.round(slot.total * 100) !== Math.round(input.expectedTotal * 100)) return null;
    if (await db.prepare("SELECT 1 FROM court_fill_offers WHERE venue_id = ? AND sport = ? AND play_date = ? AND start_min = ?").get(input.venueId, input.sport, input.date, input.startMin)) return null;
    const made = await createPromoCode({ venueId: input.venueId, sport: input.sport as Sport, code: "FILL-" + randomBytes(6).toString("hex").toUpperCase(),
      description: "Fill My Empty Courts", kind: "percent", value: input.percent, minHours: 1,
      validFrom: input.date, validTo: input.date, fromMin: input.startMin, untilMin: input.startMin + 60,
      maxUses: slot.freeCourts, maxPerCustomer: 1, combinable: false, adminId: admin.id });
    if (!made.ok) return null;
    await db.prepare("INSERT INTO court_fill_offers (venue_id, sport, play_date, start_min, promo_id) VALUES (?, ?, ?, ?, ?)").run(input.venueId, input.sport, input.date, input.startMin, made.promo.id);
    await logAction(admin, { venueId: input.venueId, action: "promo.created", detail: made.promo.code + " · Fill My Empty Courts · " + input.date + " · " + input.startMin + " · " + input.percent + "%" });
    return { code: made.promo.code, maxUses: slot.freeCourts };
  });
}
