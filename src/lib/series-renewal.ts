import { getDb } from "./db";
import { bookingLinkPath } from "./booking-access";
import { refuse } from "./entitlements";
import { seriesWeeks, windowFor } from "./house-rules";
import { isLocale, translator, type Locale } from "./i18n";
import { linkIn } from "./link-locale";
import { accountLocale, enqueue } from "./outbox";
import { declaredAdult } from "./player-profiles";
import { shortDate } from "./region";
import { siteName } from "./site";
import { venueBaseUrl } from "./storefront";
import { addDays, localDateOf } from "./time";
import { MAX_SERIES_WEEKS, type Refusal, type Sport } from "./types";
import { venueZoneOf } from "./zones";

/**
 * A regular's weekly court booking, warned before it ends and renewed in one step (docs/features/booking.md#renewing-a-weekly-booking).
 *
 * - **The warning**: once per series, when its last remaining week is within RENEW_NOTICE_DAYS by the venue's clock, the customer is
 *   emailed "Your weekly booking ends on …" with a link that opens that week on My Booking, ready to renew (`tellSeriesEnding`, run
 *   by the scheduler). Nobody to write to (a series made at the counter with no address) is for staff only.
 * - **The renewal** is a new weekly booking made through the booking route like any other (`renewalRequest` fills its court, weekday,
 *   start, length and people in from the series): availability under the lock, today's prices and rules, the venue's payment rules;
 *   weeks taken meanwhile skipped and named. Its bookings carry `renews_series` (migration 0366), so a renewed series is neither warned
 *   about nor listed again.
 * - **Staff** see the series ending in the next RENEW_LIST_DAYS (`seriesEnding`) and renew one at the counter the same way. A series a
 *   customer account booked is renewed by the desk as that account's own (decided 22 November 2026), the customer told
 *   (`tellRenewedAtDesk`); a walk-in's series keeps the counter's rule (a manager's assisted booking for more than one week).
 * - Nothing is renewed or charged by itself.
 *
 * A series is *cancelled* when none of its weeks is still booked, or a week after its last booked one was cancelled (cut short): it is
 * neither warned about, listed nor offered renewal. Classes have their own term (lib/class-terms-to-repeat.ts) and are not series here.
 */

/** The customer is warned when the last remaining week is this many days away or fewer. */
export const RENEW_NOTICE_DAYS = 7;
/** Renewal is offered, and staff see the series, from this many days before its last week ("this week or next")... */
export const RENEW_LIST_DAYS = 14;
/** ...until this many days after it. */
export const RENEW_AFTER_DAYS = 28;
/** A warning not sent within a week is not worth sending. */
const EXPIRES_MINUTES = 7 * 24 * 60;

interface WeekRow {
  id: number;
  code: string;
  series_code: string;
  court_id: number;
  sport: string;
  date: string;
  start_min: number;
  end_min: number;
  players: number | null;
  games: number | null;
  status: string;
  name: string;
  phone: string;
  email: string | null;
  user_id: number | null;
  locale: string | null;
  coach_id: number | null;
  class_id: number | null;
  venue_id: number;
  venue: string;
  court: string;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
}

const WEEKS = `SELECT b.id, b.code, b.series_code, b.court_id, b.sport, b.date, b.start_min, b.end_min, b.players, b.games, b.status, b.name, b.phone,
                      b.email, b.user_id, b.locale, b.coach_id, b.class_id, c.venue_id, v.name AS venue, c.name AS court, v.time_zone, v.lat, v.lng
                 FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id`;

/** What a series is now: its last week still booked, how long it first ran, and whether it was cancelled or cut short. */
function standing(weeks: WeekRow[]): { last: WeekRow; length: number } | null {
  const booked = weeks.filter((w) => w.status === "confirmed");
  if (booked.length === 0) return null;
  const last = booked.reduce((a, w) => (w.date > a.date ? w : a));
  // Cut short: a later week was cancelled (by the customer or the venue). Its end was chosen; it is not "ending".
  if (weeks.some((w) => w.status !== "confirmed" && w.date > last.date)) return null;
  const first = weeks.reduce((a, w) => (w.date < a.date ? w : a)).date;
  const lastMade = weeks.reduce((a, w) => (w.date > a.date ? w : a)).date;
  const length = Math.round((Date.parse(`${lastMade}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86_400_000)) + 1;
  return { last, length };
}

/** Has a booking still standing been made renewing this series? */
async function renewed(seriesCode: string): Promise<boolean> {
  return (
    (await getDb()
      .prepare("SELECT 1 FROM bookings WHERE UPPER(renews_series) = UPPER(?) AND status = 'confirmed' LIMIT 1")
      .get(seriesCode)) !== undefined
  );
}

const zoneOfRow = (w: WeekRow) => venueZoneOf({ time_zone: w.time_zone, lat: w.lat, lng: w.lng });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export interface Renewal {
  seriesCode: string;
  /** The last week still booked: its code opens it on My Booking. */
  code: string;
  lastDate: string;
  /** The first week the renewal books: the week after the last, or the first such week still to come. */
  from: string;
  /** Weeks offered: the series' original length, at most what the venue allows. */
  weeks: number;
  maxWeeks: number;
  venueId: number;
  venueName: string;
  courtId: number;
  courtName: string;
  sport: Sport;
  startMin: number;
  endMin: number;
  players: number;
  games: number | null;
  name: string;
  phone: string;
  email: string | null;
  userId: number | null;
  /** Who takes part, where the series names people (a child): their ids, and whether the customer takes a place too. */
  participantIds: number[];
  customerTakesPart: boolean;
  coachId: number | null;
}

/**
 * The renewal of the series a booking belongs to, for the number it was booked with, or why there is none: not a weekly booking
 * (`RENEW_NOT_FOUND`), cancelled or cut short (`RENEW_CANCELLED`), renewed already (`RENEW_DONE`), too early (`RENEW_NOT_YET`) or too
 * late (`RENEW_TOO_LATE`). `seriesOrCode` is the series' code or one of its bookings' codes.
 */
export async function renewalFor(seriesOrCode: string, phone: string, now = new Date()): Promise<Renewal | Refusal> {
  const db = getDb();
  const asked = seriesOrCode.trim();
  const own = (await db
    .prepare("SELECT series_code FROM bookings WHERE (UPPER(code) = UPPER(?) OR UPPER(series_code) = UPPER(?)) AND phone_key = phone_key(?) AND series_code IS NOT NULL LIMIT 1")
    .get(asked, asked, phone)) as { series_code: string } | undefined;
  if (!own) return refuse("RENEW_NOT_FOUND");
  const weeks = (await db.prepare(`${WEEKS} WHERE b.series_code = ? AND b.phone_key = phone_key(?) ORDER BY b.date`).all(own.series_code, phone)) as WeekRow[];
  if (weeks.length === 0 || weeks.some((w) => w.class_id !== null)) return refuse("RENEW_NOT_FOUND");
  const state = standing(weeks);
  if (!state) return refuse("RENEW_CANCELLED");
  if (await renewed(own.series_code)) return refuse("RENEW_DONE");
  const { last, length } = state;
  const today = localDateOf(now.toISOString(), zoneOfRow(last));
  if (daysBetween(today, last.date) > RENEW_LIST_DAYS) return refuse("RENEW_NOT_YET", { date: addDays(last.date, -RENEW_LIST_DAYS) });
  if (daysBetween(last.date, today) > RENEW_AFTER_DAYS) return refuse("RENEW_TOO_LATE");
  // The same weekly pattern: the week after the last, or the first such week after today.
  let from = addDays(last.date, 7);
  while (from <= today) from = addDays(from, 7);
  // Its first week inside the days ahead this number may book here (a weekly booking's first week always is): from then.
  const ahead = await windowFor(last.venue_id, [last.phone]);
  if (daysBetween(today, from) > ahead) return refuse("RENEW_NOT_YET", { date: addDays(from, -ahead) });
  const maxWeeks = Math.min(MAX_SERIES_WEEKS, await seriesWeeks(last.venue_id));
  const people = (await db
    .prepare("SELECT takes_part_as, participant_id FROM booking_participants WHERE booking_id = ? ORDER BY id")
    .all(last.id)) as { takes_part_as: string; participant_id: number | null }[];
  const participantIds = people.filter((p) => p.takes_part_as === "participant" && p.participant_id !== null).map((p) => p.participant_id!);
  return {
    seriesCode: last.series_code,
    code: last.code,
    lastDate: last.date,
    from,
    weeks: Math.max(1, Math.min(length, maxWeeks)),
    maxWeeks,
    venueId: last.venue_id,
    venueName: last.venue,
    courtId: last.court_id,
    courtName: last.court,
    sport: last.sport as Sport,
    startMin: last.start_min,
    endMin: last.end_min,
    players: last.players ?? 1,
    games: last.games,
    name: last.name,
    phone: last.phone,
    email: last.email,
    userId: last.user_id,
    participantIds,
    customerTakesPart: participantIds.length === 0 || people.some((p) => p.takes_part_as === "customer"),
    coachId: last.coach_id,
  };
}

/** Is this a refusal rather than a renewal? */
export const isRenewal = (r: Renewal | Refusal): r is Renewal => !("ok" in r);

/**
 * A booking request's body for renewing the series `body.renews`, for the number `body.phone` (lib/../app/api/bookings/route.ts): the
 * series' court, activity, start, length, players and people, from its renewal's first week, `body.weeks` weeks (its original length
 * where not given), weeks taken meanwhile skipped. What only the asker can say is kept from the body (paying at the counter, a manager's
 * override, a waiver ticked); everything else is the series' own, so a renewal cannot be pointed at another court or time.
 */
export async function renewalRequest(
  body: Record<string, unknown>
): Promise<{ ok: true; body: Record<string, unknown>; seriesCode: string; account: number | null } | Refusal> {
  const { renews, phone, weeks } = body;
  if (typeof renews !== "string" || renews.trim() === "" || typeof phone !== "string") return refuse("RENEW_NOT_FOUND");
  const plan = await renewalFor(renews, phone);
  if (!isRenewal(plan)) return plan;
  const kept = Object.fromEntries(
    ["paidAtCounter", "overridePolicies", "overrideReason", "agreeWaiver", "payFromWallet"].filter((k) => body[k] !== undefined).map((k) => [k, body[k]])
  );
  let coach: Record<string, unknown> = {};
  if (plan.coachId !== null) {
    const { coachChoice } = await import("./lesson-coaches");
    coach = (await coachChoice(plan.venueId)) === "venue" ? { assignCoach: true } : { coachId: plan.coachId };
  }
  // The customer account the series was booked with, where it still exists: the desk renews it as that account's own.
  const account =
    plan.userId !== null && (await getDb().prepare("SELECT 1 FROM users WHERE id = ?").get(plan.userId)) !== undefined ? plan.userId : null;
  return {
    ok: true,
    seriesCode: plan.seriesCode,
    account,
    body: {
      ...kept,
      courtId: plan.courtId,
      sport: plan.sport,
      date: plan.from,
      start: plan.startMin,
      ...(plan.games !== null ? { games: plan.games } : { end: plan.endMin }),
      weeks: weeks === undefined || weeks === null ? plan.weeks : weeks,
      skipConflicts: true,
      name: plan.name,
      phone: plan.phone,
      ...(plan.email ? { email: plan.email } : {}),
      ...(plan.players > 1 ? { players: plan.players } : {}),
      ...(plan.participantIds.length > 0 ? { participantIds: plan.participantIds, customerTakesPart: plan.customerTakesPart } : {}),
      ...coach,
    },
  };
}

/** The bookings a renewal made are kept as its renewal, so the series is not warned about or listed again. */
export async function markRenewal(bookingIds: number[], seriesCode: string): Promise<void> {
  if (bookingIds.length === 0) return;
  await getDb()
    .prepare(`UPDATE bookings SET renews_series = ? WHERE id IN (${bookingIds.map(() => "?").join(",")})`)
    .run(seriesCode.toUpperCase(), ...bookingIds);
}

/** The series whose last week still booked is today or within `toDays` of it (by each venue's clock), not renewed, cancelled or cut short. */
async function endingSeries(venueIds: number[] | null, toDays: number, now: Date): Promise<{ last: WeekRow; length: number }[]> {
  if (venueIds !== null && venueIds.length === 0) return [];
  const utcToday = now.toISOString().slice(0, 10);
  const scope = venueIds === null ? "" : ` AND c.venue_id IN (${venueIds.map(() => "?").join(",")})`;
  // Candidates: weekly court bookings with a week still booked within the window (a day either side for the venues' clocks); one
  // booked beyond it is not ending, and is left out below.
  const rows = (await getDb()
    .prepare(
      `${WEEKS}
        WHERE b.series_code IN (
                SELECT s.series_code FROM bookings s
                 WHERE s.date BETWEEN ? AND ? AND s.series_code IS NOT NULL AND s.status = 'confirmed' AND s.class_id IS NULL AND s.demo = 0 AND NOT s.test)
          AND v.suspended_at IS NULL AND v.closed_at IS NULL${scope}
          AND NOT EXISTS (SELECT 1 FROM bookings r WHERE UPPER(r.renews_series) = UPPER(b.series_code) AND r.status = 'confirmed')
        ORDER BY b.series_code, b.date
        LIMIT 5000`
    )
    .all(addDays(utcToday, -1), addDays(utcToday, toDays + 1), ...(venueIds ?? []))) as WeekRow[];
  const bySeries = new Map<string, WeekRow[]>();
  for (const r of rows) bySeries.set(r.series_code, [...(bySeries.get(r.series_code) ?? []), r]);
  const out: { last: WeekRow; length: number }[] = [];
  for (const weeks of bySeries.values()) {
    // One customer's series (a counter correction can give weeks another number: the last week's is the one asked about).
    if (weeks.some((w) => w.class_id !== null)) continue;
    const s = standing(weeks);
    if (!s) continue;
    const today = localDateOf(now.toISOString(), zoneOfRow(s.last));
    const left = daysBetween(today, s.last.date);
    if (left < 0 || left > toDays) continue;
    out.push(s);
  }
  return out.sort((a, b) => a.last.date.localeCompare(b.last.date) || a.last.start_min - b.last.start_min);
}

export interface SeriesEnding {
  seriesCode: string;
  /** Its last week still booked. */
  code: string;
  lastDate: string;
  venueId: number;
  venueName: string;
  courtName: string;
  startMin: number;
  endMin: number;
  name: string;
  phone: string;
  /** Whether the customer is emailed about it; without, it is for staff to raise. */
  told: boolean;
  /** Weeks a renewal books unless staff choose otherwise. */
  weeks: number;
  /** Where its next week is still beyond the days ahead its customer may book: the day it can be renewed from. */
  renewFrom: string | null;
}

/** Staff's list: weekly bookings at these venues (null: all) whose last week is within RENEW_LIST_DAYS, not renewed or cancelled. */
export async function seriesEnding(venueIds: number[] | null, now = new Date()): Promise<SeriesEnding[]> {
  const out: SeriesEnding[] = [];
  for (const { last, length } of await endingSeries(venueIds, RENEW_LIST_DAYS, now)) {
    const reader = await readerFor(last);
    out.push({
      seriesCode: last.series_code,
      code: last.code,
      lastDate: last.date,
      venueId: last.venue_id,
      venueName: last.venue,
      courtName: last.court,
      startMin: last.start_min,
      endMin: last.end_min,
      name: last.name,
      phone: last.phone,
      told: reader !== null,
      weeks: Math.max(1, Math.min(length, MAX_SERIES_WEEKS, await seriesWeeks(last.venue_id))),
      renewFrom: await renewFromDate(last, now),
    });
  }
  return out;
}

/** The day a series ending can be renewed from, where that is not today: its next week beyond its customer's booking window. */
async function renewFromDate(last: WeekRow, now: Date): Promise<string | null> {
  const today = localDateOf(now.toISOString(), zoneOfRow(last));
  const from = addDays(last.date, 7);
  const ahead = await windowFor(last.venue_id, [last.phone]);
  return daysBetween(today, from) > ahead ? addDays(from, -ahead) : null;
}

/**
 * Whom the warning goes to: the booking's address, or else its account's (an adult's), in their language; null where there is
 * nobody to write to, or the account said it is under 18.
 */
async function readerFor(w: WeekRow): Promise<{ email: string; locale: Locale; name: string } | null> {
  const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;
  if (w.user_id !== null) {
    if ((await declaredAdult(w.user_id)) === false) return null;
    const user = (await getDb().prepare("SELECT email, name FROM users WHERE id = ?").get(w.user_id)) as { email: string | null; name: string } | undefined;
    const email = (w.email ?? "").trim() || (user?.email ?? "").trim();
    if (!email) return null;
    return { email, locale: isLocale(w.locale) ? w.locale : await accountLocale(w.user_id), name: first(w.name) };
  }
  const email = (w.email ?? "").trim();
  if (!email) return null;
  return { email, locale: isLocale(w.locale) ? w.locale : "en", name: first(w.name) };
}

let looked = 0;

/**
 * Warn once per series whose last remaining week is within RENEW_NOTICE_DAYS (see the top). Looks at most every 30 minutes unless asked
 * to (`force`). Answers how many were written.
 */
export async function tellSeriesEnding(now = new Date(), force = false): Promise<number> {
  if (!force && now.getTime() - looked < 30 * 60_000) return 0;
  looked = now.getTime();
  let written = 0;
  for (const { last } of await endingSeries(null, RENEW_NOTICE_DAYS, now)) {
    const reader = await readerFor(last);
    if (!reader) continue;
    const dedupeKey = `series-ending:${last.series_code.toUpperCase()}`;
    if ((await getDb().prepare("SELECT 1 FROM messages WHERE dedupe_key = ?").get(dedupeKey)) !== undefined) continue;
    const t = translator(reader.locale, siteName());
    const link = linkIn(`${await venueBaseUrl(last.venue_id)}${bookingLinkPath(last.code, last.date)}&renew=1`, reader.locale);
    const vars = { venue: last.venue, court: last.court, date: shortDate(last.date, reader.locale, true), code: last.series_code };
    const text = `${t("mail.hi", { name: reader.name })}\n\n${t("renew.mail.b", { ...vars, link })}\n\n${siteName()}`;
    await enqueue({
      venueId: last.venue_id,
      bookingId: last.id,
      kind: "customer_notice",
      channel: "email",
      recipient: reader.email,
      locale: reader.locale,
      subject: "msg.programmeSubject",
      body: "msg.programmeBody",
      vars: { subject: t("renew.mail.s", vars), text },
      dedupeKey,
      expiresMinutes: EXPIRES_MINUTES,
    });
    written++;
  }
  return written;
}

/**
 * The desk renewed a weekly series its customer booked with their own account (decided 22 November 2026): the customer is told,
 * once, by email through the outbox and in their language, the weeks booked and any skipped, with the link to the first of them.
 * Nothing where there is nobody to write to. Answers whether it was written.
 */
export async function tellRenewedAtDesk(seriesCode: string, made: { id: number; code: string; date: string }[], skipped: string[]): Promise<boolean> {
  if (made.length === 0) return false;
  const last = (await getDb()
    .prepare(`${WEEKS} WHERE UPPER(b.series_code) = UPPER(?) AND b.status = 'confirmed' ORDER BY b.date DESC LIMIT 1`)
    .get(seriesCode)) as WeekRow | undefined;
  if (!last) return false;
  const reader = await readerFor(last);
  if (!reader) return false;
  const t = translator(reader.locale, siteName());
  const first = made[0];
  const day = (d: string) => shortDate(d, reader.locale);
  const link = linkIn(`${await venueBaseUrl(last.venue_id)}${bookingLinkPath(first.code, first.date)}`, reader.locale);
  const vars = { venue: last.venue, court: last.court, n: made.length, dates: made.map((b) => day(b.date)).join(", "), code: seriesCode };
  const text = [
    t("mail.hi", { name: reader.name }),
    "",
    t("renew.desk.b", { ...vars, link }),
    ...(skipped.length > 0 ? [t("renew.desk.skipped", { dates: skipped.map(day).join(", ") })] : []),
    "",
    siteName(),
  ].join("\n");
  await enqueue({
    venueId: last.venue_id,
    bookingId: first.id,
    kind: "customer_notice",
    channel: "email",
    recipient: reader.email,
    locale: reader.locale,
    subject: "msg.programmeSubject",
    body: "msg.programmeBody",
    vars: { subject: t("renew.desk.s", vars), text },
    dedupeKey: `series-renewed:${first.code.toUpperCase()}`,
    expiresMinutes: EXPIRES_MINUTES,
  });
  return true;
}
