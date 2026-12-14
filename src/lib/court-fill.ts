import { randomBytes } from "node:crypto";
import { getDb, withTransaction } from "./db";
import { getVenue, searchAvailability, createPromoCode, promoById } from "./store";
import { LISTED_PUBLICLY } from "./listing";
import { courtOffers } from "./court-activities";
import { addDays, forCourt, peakWindow, isValidDateString, todayISO } from "./time";
import { peakRules } from "./peak";
import { releaseExpiredHolds } from "./holds";
import { venueDemandBand, type DemandBand } from "./court-fill-demand";
import { canAccessVenue, type Admin } from "./admin-auth";
import { logAction } from "./activity";
import { isMarketplace } from "./mode";

export interface FillSlot { courtId: number; courtName: string; startMin: number; total: number; offPeak: boolean; offer: { code: string; used: number; limit: number | null; status: string; percent: number } | null }
export interface FillReport { venueId: number; sport: string; date: string; area: string; demand: DemandBand; slots: FillSlot[]; sampledHours: number }

export function fillDateAllowed(date: string, today: string): boolean {
  return isValidDateString(date) && addDays(date, 0) === date && date >= today && date <= addDays(today, 6);
}

async function venueFor(admin: Admin, venueId: number, sport: string, date: string) {
  if (!isMarketplace() || admin.role !== "manager" || !canAccessVenue(admin, venueId)) return null;
  if (!await getDb().prepare(`SELECT 1 FROM venues v WHERE v.id = ? AND ${LISTED_PUBLICLY} AND v.access = 'public'`).get(venueId)) return null;
  const venue = await getVenue(venueId);
  if (!venue || !fillDateAllowed(date, todayISO(venue.timeZone))) return null;
  // Limit the scope of each scan, even if a venue imports very large inventory.
  const courts = venue.courts.filter(c => !c.classesOnly && courtOffers(c, sport));
  if (courts.length === 0 || courts.length > 100) return null;
  return { venue, courts };
}

/** One-hour, ordinary timed public starts, using the same availability engine as customers. */
export async function courtFillReport(admin: Admin, venueId: number, sport: string, date: string): Promise<FillReport | null> {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return null;
  const { venue, courts } = scope;
  const rules = await peakRules(venueId);
  const [results, demand, offers] = await Promise.all([
    searchAvailability({ venueIds: [venueId], sport, date, fromMin: 0, toMin: 1380, minutes: 60, limit: 48 }),
    venueDemandBand(venue.area, sport, date),
    getDb().prepare("SELECT start_min, promo_id FROM court_fill_offers WHERE venue_id = ? AND sport = ? AND play_date = ? ORDER BY start_min").all(venueId, sport, date) as Promise<{ start_min: number; promo_id: number }[]>,
  ]);
  const byStart = new Map<number, FillSlot>();
  for (const c of results) {
    if (c.venue.access !== "public" || c.needs || c.games || c.laneOnArrival || c.court.capacity !== 1 ||
        c.court.perPlayer || c.court.unmanned || c.endMin !== c.startMin + 60 || c.startMin > 1380 || c.startMin % 60 !== 0 || c.totalPrice <= 0) continue;
    // A promotion is sport-wide, not court-specific. Check every court's peak window conservatively.
    const offPeak = courts.every(court => {
      const w = peakWindow(date, forCourt(rules, { ...court, sport }));
      return w.from >= w.until || c.endMin <= w.from || c.startMin >= w.until;
    });
    byStart.set(c.startMin, { courtId: c.court.id, courtName: c.court.name, startMin: c.startMin, total: c.totalPrice, offPeak, offer: null });
  }
  const sampledHours = byStart.size;
  // Tag free starts with their already-approved offers; the separate history includes sold-out hours.
  for (const o of offers) {
    const promo = await promoById(o.promo_id);
    if (!promo) continue;
    const s = byStart.get(o.start_min);
    if (s) s.offer = { code: promo.code, used: Number(promo.used), limit: promo.maxUses, status: promo.status, percent: promo.value };
  }
  return { venueId, sport, date, area: venue.area, demand, sampledHours, slots: [...byStart.values()] };
}

export async function courtFillOffers(admin: Admin, venueId: number, sport: string, date: string) {
  const scope = await venueFor(admin, venueId, sport, date);
  if (!scope) return [];
  const today = todayISO(scope.venue.timeZone);
  const rows = await getDb().prepare("SELECT sport, play_date, start_min, promo_id FROM court_fill_offers WHERE venue_id = ? AND play_date BETWEEN ? AND ? ORDER BY play_date DESC, start_min LIMIT 100").all(venueId, addDays(today, -30), addDays(today, 6)) as { sport: string; play_date: string; start_min: number; promo_id: number }[];
  const out = [];
  for (const row of rows) {
    const p = await promoById(row.promo_id);
    if (!p) continue;
    const activity = await getDb().prepare(`
      SELECT COUNT(*)::int AS n, COALESCE(SUM(b.total_price), 0)::float AS value,
             COALESCE(SUM(u.discount), 0)::float AS discount
      FROM promo_uses u JOIN bookings b ON b.id = u.booking_id JOIN courts c ON c.id = b.court_id
      WHERE u.promo_id = ? AND c.venue_id = ? AND b.status = 'confirmed' AND b.hold_until IS NULL AND b.test IS NOT TRUE
    `).get(row.promo_id, venueId) as { n: number; value: number; discount: number };
    out.push({ date: row.play_date, sport: row.sport, startMin: row.start_min, code: p.code, percent: p.value, used: Number(p.used), limit: p.maxUses, status: p.status,
      confirmedBookings: Number(activity.n), bookingValue: Number(activity.value), discountGiven: Number(activity.discount) });
  }
  return out;
}

/** An explicit manager approval, never a change to base rates or an automatic campaign. */
export async function approveFillOffer(admin: Admin, input: { venueId: number; sport: string; date: string; startMin: number; percent: number; expectedTotal: number }) {
  if (!Number.isInteger(input.startMin) || input.startMin < 0 || input.startMin > 1380 || input.startMin % 60 !== 0 ||
      !Number.isInteger(input.percent) || input.percent < 5 || input.percent > 30 || !Number.isFinite(input.expectedTotal) || input.expectedTotal <= 0) return null;
  if (!await venueFor(admin, input.venueId, input.sport, input.date)) return null;
  await releaseExpiredHolds();
  return withTransaction(async () => {
    const db = getDb();
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(input.venueId);
    // Recheck under the venue lock; an exact-date, exact-hour offer may only be approved once.
    const report = await courtFillReport(admin, input.venueId, input.sport, input.date);
    const slot = report?.slots.find(s => s.startMin === input.startMin);
    if (!slot || !slot.offPeak || slot.offer || Math.round(slot.total * 100) !== Math.round(input.expectedTotal * 100)) return null;
    if (await db.prepare("SELECT 1 FROM court_fill_offers WHERE venue_id = ? AND sport = ? AND play_date = ? AND start_min = ?").get(input.venueId, input.sport, input.date, input.startMin)) return null;
    const made = await createPromoCode({ venueId: input.venueId, sport: input.sport, code: "FILL-" + randomBytes(6).toString("hex").toUpperCase(),
      description: "Fill My Empty Courts", kind: "percent", value: input.percent, minHours: 1,
      validFrom: input.date, validTo: input.date, fromMin: input.startMin, untilMin: input.startMin + 60,
      maxUses: 1, maxPerCustomer: 1, combinable: false, adminId: admin.id });
    if (!made.ok) return null;
    await db.prepare("INSERT INTO court_fill_offers (venue_id, sport, play_date, start_min, promo_id) VALUES (?, ?, ?, ?, ?)").run(input.venueId, input.sport, input.date, input.startMin, made.promo.id);
    await logAction(admin, { venueId: input.venueId, action: "promo.created", detail: made.promo.code + " · Fill My Empty Courts · " + input.date + " · " + input.startMin + " · " + input.percent + "%" });
    return { code: made.promo.code };
  });
}
