import { getDb, withTransaction } from "./db";
import { formatMinute, isMinute } from "./interval";
import { isAmount, money } from "./region";
import { addDays, dayOfWeek, isValidDateString, todayISO } from "./time";
import { venueZoneOf } from "./zones";
import type { Court, CourtActivity, CourtHoursChange, CourtPeakLights, CourtRateChange } from "./types";
import { readLights, readOwnPeak } from "./court-pricing";
import { peakLightsOn, readPeakLights } from "./pricing";
import { readDateHours } from "./date-hours";
import {
  WEEKDAYS,
  changeOn,
  specialOn,
  hoursFor,
  hoursOn,
  parseHoursChanges,
  parseWeekHours,
  validateUsualHours,
  validateWeekHours,
  type DatedHours,
  type HoursChange,
  type WeekHours,
} from "./week-hours";
import { policiesFor, policyHoursOn, updatePolicy, type BookingPolicy } from "./booking-policy";

/**
 * Opening hours and court rates changed from a date (audit R8 X1-13, ADR 0027).
 *
 * What is stored now (the venue's hours, the court's rates and activities'
 * rates, its booking rules) is what is in force today. A change from a later
 * date is a row of its own (`venue_hours_changes`, `court_changes`), a whole
 * set of hours or rates, and the venue and court rows carry the list
 * (`venues.hours_changes`, `courts.dated_changes`, kept by the database), so
 * every lookup that already reads hours or rates for a date resolves it there
 * (`hoursOn`, `policiesFor(…, date)`, `priceBooking`): the date booked decides,
 * and nothing about a booking already made changes. No scheduler is needed:
 * once its date comes a change applies by that rule alone, and it is made the
 * current settings (`applyDue…`) the next time staff look at or change them.
 */

/** A booking the change would leave outside the hours, for staff to move or cancel. */
export interface StrandedBooking {
  code: string;
  date: string;
  startMin: number;
  endMin: number;
  court: string;
}

export type DatedRefusal = { ok: false; error: string; stranded?: StrandedBooking[] };

const LATER_ONLY = "Choose a date after today: a change from today is saved with the settings as usual.";
export const NOT_WAITING = "That change is not waiting to apply.";

/** One line for the activity log and the editor: 08:00–23:00, Fri 16:00–02:00, Sun closed. */
export function describeHours(h: { openMin: number; closeMin: number; weekHours?: WeekHours | null }): string {
  const days = (h.weekHours ?? [])
    .map((d, i) => (d === null ? null : d === "closed" ? `${WEEKDAYS[i].slice(0, 3)} closed` : `${WEEKDAYS[i].slice(0, 3)} ${formatMinute(d.open)}–${formatMinute(d.close)}`))
    .filter((x): x is string => x !== null);
  return [`${formatMinute(h.openMin)}–${formatMinute(h.closeMin)}`, ...days].join(", ");
}

function describeRates(r: {
  offPeakRate: number;
  peakRate: number;
  memberOffPeakRate: number | null;
  memberPeakRate: number | null;
  activities?: CourtActivity[];
  peakLights?: CourtPeakLights | null;
}): string {
  const member = r.memberOffPeakRate !== null || r.memberPeakRate !== null ? `; members ${r.memberOffPeakRate === null ? "—" : money(r.memberOffPeakRate)}/${r.memberPeakRate === null ? "—" : money(r.memberPeakRate)}` : "";
  const own = (r.activities ?? []).filter((a) => a.offPeakRate !== null).map((a) => `; ${a.sport} ${money(a.offPeakRate!)}/${money(a.peakRate!)}`);
  return `${money(r.offPeakRate)}/${money(r.peakRate)}${member}${own.join("")}${r.peakLights ? `; ${describePeakLights(r.peakLights)}` : ""}`;
}

/** "peak weekdays 17:00–23:00, weekends the venue's; lights RM10.00 an hour from 19:00", for the activity log. */
export function describePeakLights(p: CourtPeakLights): string {
  const w = (x: { from: number; until: number } | null | undefined) => (x ? `${formatMinute(x.from)}–${formatMinute(x.until)}` : "the venue's");
  return `peak weekdays ${w(p.ownPeak?.weekday)}, weekends ${w(p.ownPeak?.weekend)}; lights ${p.lights ? `${money(p.lights.perHour)} an hour from ${formatMinute(p.lights.fromMin)}` : "none"}`;
}

// ------------------------------------------------------------ venue hours

type VenueHoursRow = { id: number; open_min: number; close_min: number; week_hours: string | null; hours_changes: string | null; time_zone: string | null; lat: number | null; lng: number | null };

async function venueRow(venueId: number): Promise<VenueHoursRow | undefined> {
  return (await getDb()
    .prepare("SELECT id, open_min, close_min, week_hours, hours_changes, time_zone, lat, lng FROM venues WHERE id = ?")
    .get(venueId)) as VenueHoursRow | undefined;
}

function storedOf(row: VenueHoursRow): DatedHours & { weekHours: WeekHours | null; hoursChanges: HoursChange[] } {
  return { openMin: row.open_min, closeMin: row.close_min, weekHours: parseWeekHours(row.week_hours), hoursChanges: parseHoursChanges(row.hours_changes) };
}

/**
 * Make a venue's changes whose date has come its current hours: the latest
 * such one becomes `open_min`/`close_min`/`week_hours`, and those rows go.
 * Reads never need this (they resolve by date); it keeps the editor and the
 * current settings true. Returns how many were made current.
 */
export async function applyDueHours(venueId: number): Promise<number> {
  return withTransaction(async () => {
    const row = await venueRow(venueId);
    if (!row) return 0;
    const today = todayISO(venueZoneOf(row));
    const due = parseHoursChanges(row.hours_changes).filter((c) => c.from <= today);
    if (due.length === 0) return 0;
    const now = due[due.length - 1];
    const db = getDb();
    await db
      .prepare("UPDATE venues SET open_min = ?, close_min = ?, week_hours = ? WHERE id = ?")
      .run(now.openMin, now.closeMin, now.weekHours ? JSON.stringify(now.weekHours) : null, venueId);
    await db.prepare("DELETE FROM venue_hours_changes WHERE venue_id = ? AND from_date <= ?").run(venueId, today);
    return due.length;
  });
}

/** The changes to a venue's hours not yet in force, soonest first (those whose date has come made current first). */
export async function listHoursChanges(venueId: number): Promise<HoursChange[]> {
  await applyDueHours(venueId);
  const row = await venueRow(venueId);
  return row ? parseHoursChanges(row.hours_changes) : [];
}

/**
 * Bookings to come at a venue that are inside the hours as they stand
 * (`before`) on their date and would fall outside them as `after` sets them:
 * every one, soonest first, so staff can move or cancel them.
 */
export async function strandedByHours(venueId: number, before: DatedHours, after: DatedHours, today: string): Promise<StrandedBooking[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.date, b.start_min, b.end_min, b.court_id, c.name AS court FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id = ? AND b.date >= ? AND b.status = 'confirmed' AND b.class_id IS NULL
        ORDER BY b.date, b.start_min, c.name, b.code`
    )
    .all(venueId, today)) as { code: string; date: string; start_min: number; end_min: number; court_id: number; court: string }[];
  // A date with hours of its own keeps them whatever the usual hours become (lib/date-hours.ts): the whole venue's, or a court's.
  const last = rows.length > 0 ? rows[rows.length - 1].date : today;
  const dateHours = (await readDateHours([venueId], today, last > today ? last : today)).get(venueId) ?? [];
  const was_ = { ...before, dateHours };
  const now_ = { ...after, dateHours };
  return rows
    .filter((r) => {
      if (specialOn({ dateHours }, r.date, r.court_id)) return false;
      const was = hoursOn(was_, r.date);
      const now = hoursOn(now_, r.date);
      if (was.closed === now.closed && was.openMin === now.openMin && was.closeMin === now.closeMin) return false;
      return now.closed || r.start_min < now.openMin || r.end_min > now.closeMin;
    })
    .map((r) => ({ code: r.code, date: r.date, startMin: r.start_min, endMin: r.end_min, court: r.court }));
}

/** "N bookings already made fall outside those hours", with every one of them. */
export function strandedRefusal(stranded: StrandedBooking[]): DatedRefusal {
  return {
    ok: false,
    error: `${stranded.length} booking${stranded.length === 1 ? "" : "s"} already made fall${stranded.length === 1 ? "s" : ""} outside those hours. Move or cancel ${stranded.length === 1 ? "it" : "them"} first.`,
    stranded,
  };
}

/** Where one version of the hours meets the next, the evening before may not run into the next day's opening. */
export function boundaryClash(hours: DatedHours): string | null {
  for (const c of hours.hoursChanges ?? []) {
    const eve = addDays(c.from, -1);
    const today = hoursOn(hours, eve);
    const tomorrow = hoursOn(hours, c.from);
    if (today.closed || tomorrow.closed) continue;
    if (today.closeMin - 1440 > tomorrow.openMin) return `The evening before ${c.from} runs past that day's opening. Close earlier, or open later from ${c.from}.`;
  }
  // Where a date with the whole venue's own hours meets the days either side of it (lib/date-hours.ts), as the hours are now set.
  for (const d of hours.dateHours ?? []) {
    if (d.courtId !== null) continue;
    for (const day of [d.date, addDays(d.date, 1)]) {
      const eve = hoursOn(hours, addDays(day, -1));
      const morning = hoursOn(hours, day);
      if (eve.closed || morning.closed) continue;
      if (eve.closeMin - 1440 > morning.openMin) return `The evening before ${day} runs past that day's opening. Close earlier, or open later from ${day}.`;
    }
  }
  return null;
}

/** A venue's hours for single dates from today on, for the checks of a change to its usual hours. */
export async function dateHoursFrom(venueId: number, today: string): Promise<DatedHours["dateHours"]> {
  return (await readDateHours([venueId], today, "9999-12-31")).get(venueId) ?? [];
}

function readFrom(from: unknown, today: string): string | DatedRefusal {
  if (typeof from !== "string" || !isValidDateString(from)) return { ok: false, error: "A valid date is required." };
  if (from <= today) return { ok: false, error: LATER_ONLY };
  return from;
}

/**
 * Set a venue's hours from a later date, or change one set already (`id`):
 * the usual hours and the week, as a whole. Refused while bookings already
 * made on the dates it changes fall outside it, listing every one.
 */
export async function setHoursChange(
  venueId: number,
  input: { id?: number; from: unknown; openMin: unknown; closeMin: unknown; weekHours?: unknown }
): Promise<{ ok: true; change: HoursChange; was: string; now: string } | DatedRefusal> {
  await applyDueHours(venueId);
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof setHoursChange>>>([venueId], async () => {
    const row = await venueRow(venueId);
    if (!row) return { ok: false, error: "Venue not found." };
    const today = todayISO(venueZoneOf(row));
    const from = readFrom(input.from, today);
    if (typeof from !== "string") return from;
    if (!isMinute(input.openMin) || !isMinute(input.closeMin)) return { ok: false, error: "Opening hours are whole minutes." };
    const usual = validateUsualHours(input.openMin, input.closeMin);
    if (!usual.ok) return usual;
    const hours = { openMin: input.openMin as number, closeMin: input.closeMin as number };
    const week = validateWeekHours(input.weekHours ?? null, hours);
    if (!week.ok) return week;

    const before = { ...storedOf(row), dateHours: await dateHoursFrom(venueId, today) };
    const editing = input.id !== undefined ? before.hoursChanges.find((c) => c.id === input.id) : undefined;
    if (input.id !== undefined && !editing) return { ok: false, error: NOT_WAITING };
    if (before.hoursChanges.some((c) => c.from === from && c.id !== input.id))
      return { ok: false, error: `There is already a change from ${from}. Change that one instead.` };
    const change: HoursChange = { id: input.id ?? 0, from, ...hours, weekHours: week.week };
    const after = { ...before, hoursChanges: [...before.hoursChanges.filter((c) => c.id !== input.id), change].sort((a, b) => a.from.localeCompare(b.from)) };
    const clash = boundaryClash(after);
    if (clash) return { ok: false, error: clash };
    const stranded = await strandedByHours(venueId, before, after, today);
    if (stranded.length > 0) return strandedRefusal(stranded);

    const db = getDb();
    const json = week.week ? JSON.stringify(week.week) : null;
    let id = input.id;
    if (editing)
      await db
        .prepare("UPDATE venue_hours_changes SET from_date = ?, open_min = ?, close_min = ?, week_hours = ? WHERE id = ? AND venue_id = ?")
        .run(from, hours.openMin, hours.closeMin, json, editing.id, venueId);
    else
      id = (
        (await db
          .prepare("INSERT INTO venue_hours_changes (venue_id, from_date, open_min, close_min, week_hours) VALUES (?, ?, ?, ?, ?) RETURNING id")
          .get(venueId, from, hours.openMin, hours.closeMin, json)) as { id: number }
      ).id;
    return {
      ok: true,
      change: { ...change, id: id! },
      was: describeHours(editing ? { ...editing } : hoursFor(before, from)),
      now: describeHours(change),
    };
  });
}

/** Withdraw a change not yet in force; refused while bookings made under it would fall outside the hours left. */
export async function withdrawHoursChange(venueId: number, id: number): Promise<{ ok: true; change: HoursChange; then: string } | DatedRefusal> {
  await applyDueHours(venueId);
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof withdrawHoursChange>>>([venueId], async () => {
    const row = await venueRow(venueId);
    if (!row) return { ok: false, error: "Venue not found." };
    const before = { ...storedOf(row), dateHours: await dateHoursFrom(venueId, todayISO(venueZoneOf(row))) };
    const change = before.hoursChanges.find((c) => c.id === id);
    if (!change) return { ok: false, error: NOT_WAITING };
    const after = { ...before, hoursChanges: before.hoursChanges.filter((c) => c.id !== id) };
    const clash = boundaryClash(after);
    if (clash) return { ok: false, error: clash };
    const stranded = await strandedByHours(venueId, before, after, todayISO(venueZoneOf(row)));
    if (stranded.length > 0) return strandedRefusal(stranded);
    await getDb().prepare("DELETE FROM venue_hours_changes WHERE id = ? AND venue_id = ?").run(id, venueId);
    return { ok: true, change, then: describeHours(hoursFor(after, change.from)) };
  });
}

// ------------------------------------------------------------ courts

type CourtRow = { id: number; venue_id: number; name: string; sport: string; dated_changes: string | null };

async function courtRows(where: { courtId: number } | { venueId: number }): Promise<CourtRow[]> {
  const db = getDb();
  return "courtId" in where
    ? ((await db.prepare("SELECT id, venue_id, name, sport, dated_changes FROM courts WHERE id = ?").all(where.courtId)) as CourtRow[])
    : ((await db.prepare("SELECT id, venue_id, name, sport, dated_changes FROM courts WHERE venue_id = ? ORDER BY id").all(where.venueId)) as CourtRow[]);
}

type StoredCourtChange =
  | ({ kind: "rates" } & CourtRateChange)
  | ({ kind: "hours" } & CourtHoursChange);

function courtChangesOf(raw: string | null): StoredCourtChange[] {
  let list: Record<string, unknown>[] = [];
  try {
    list = raw ? JSON.parse(raw) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) return [];
  const rate = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return list
    .filter((c) => typeof c.from === "string")
    .map((c): StoredCourtChange =>
      c.kind === "hours"
        ? { kind: "hours", id: Number(c.id), from: c.from as string, weekHours: parseWeekHours(c.weekHours ?? null) }
        : {
            kind: "rates",
            id: Number(c.id),
            from: c.from as string,
            offPeakRate: Number(c.offPeakRate),
            peakRate: Number(c.peakRate),
            memberOffPeakRate: rate(c.memberOffPeakRate),
            memberPeakRate: rate(c.memberPeakRate),
            activities: (Array.isArray(c.activities) ? (c.activities as Record<string, unknown>[]) : []).map((a) => ({
              sport: String(a.sport),
              offPeakRate: rate(a.offPeakRate),
              peakRate: rate(a.peakRate),
            })),
            peakLights: readPeakLights(c.peakLights),
          }
    )
    .sort((a, b) => a.from.localeCompare(b.from));
}

async function venueToday(venueId: number): Promise<string> {
  const row = await venueRow(venueId);
  return todayISO(venueZoneOf(row ?? {}));
}

/**
 * Make courts' changes whose date has come their current settings: the latest
 * rates become the court's rates and its activities', the latest own hours its
 * booking rules' (court level). Reads never need this; it keeps the editors
 * and the current settings true.
 */
export async function applyDueCourtChanges(where: { courtId: number } | { venueId: number }): Promise<number> {
  let applied = 0;
  for (const court of await courtRows(where)) {
    const today = await venueToday(court.venue_id);
    const due = courtChangesOf(court.dated_changes).filter((c) => c.from <= today);
    if (due.length === 0) continue;
    await withTransaction(async () => {
      const db = getDb();
      const rates = due.filter((c): c is { kind: "rates" } & CourtRateChange => c.kind === "rates").pop();
      if (rates) {
        await db
          .prepare("UPDATE courts SET off_peak_rate = ?, peak_rate = ?, member_off_peak_rate = ?, member_peak_rate = ? WHERE id = ?")
          .run(rates.offPeakRate, rates.peakRate, rates.memberOffPeakRate, rates.memberPeakRate, court.id);
        for (const a of rates.activities)
          if (a.sport !== court.sport)
            await db
              .prepare("UPDATE court_activities SET off_peak_rate = ?, peak_rate = ? WHERE court_id = ? AND sport = ?")
              .run(a.offPeakRate, a.peakRate, court.id, a.sport);
      }
      // Its own peak hours and lights, from the latest set due that carries them (migration 0403).
      const peakLights = due.filter((c): c is { kind: "rates" } & CourtRateChange => c.kind === "rates" && !!c.peakLights).pop()?.peakLights;
      if (peakLights) {
        const p = peakLights.ownPeak;
        await db
          .prepare(
            `UPDATE courts SET peak_weekday_from_min = ?, peak_weekday_until_min = ?, peak_weekend_from_min = ?, peak_weekend_until_min = ?,
                    lights_fee = ?, lights_from_min = ? WHERE id = ?`
          )
          .run(
            p?.weekday?.from ?? null,
            p?.weekday?.until ?? null,
            p?.weekend?.from ?? null,
            p?.weekend?.until ?? null,
            peakLights.lights?.perHour ?? null,
            peakLights.lights?.fromMin ?? null,
            court.id
          );
      }
      const hours = due.filter((c): c is { kind: "hours" } & CourtHoursChange => c.kind === "hours").pop();
      if (hours) {
        const done = await updatePolicy({ court: court.id }, { weekHours: hours.weekHours });
        if (!done.ok) throw new Error(done.error);
      }
      await db.prepare("DELETE FROM court_changes WHERE court_id = ? AND from_date <= ?").run(court.id, today);
    });
    applied += due.length;
  }
  return applied;
}

export interface CourtChangeListing {
  courtId: number;
  court: string;
  rates: CourtRateChange[];
  hours: CourtHoursChange[];
}

/** Every change to a venue's courts not yet in force, court by court (those whose date has come made current first). */
export async function listCourtChanges(venueId: number): Promise<CourtChangeListing[]> {
  await applyDueCourtChanges({ venueId });
  return (await courtRows({ venueId }))
    .map((c) => {
      const all = courtChangesOf(c.dated_changes);
      return {
        courtId: c.id,
        court: c.name,
        rates: all.filter((x): x is { kind: "rates" } & CourtRateChange => x.kind === "rates").map(({ kind: _kind, ...x }) => x),
        hours: all.filter((x): x is { kind: "hours" } & CourtHoursChange => x.kind === "hours").map(({ kind: _kind, ...x }) => x),
      };
    })
    .filter((c) => c.rates.length > 0 || c.hours.length > 0);
}

/** As a court's rates are checked (lib/resources.ts). */
const MAX_RATE = 1000;

/** A rate as given: a number from 0 to MAX_RATE, or (where it may be left out) blank; else the refusal. */
function readRate(v: unknown, optional: boolean): number | null | string {
  if (optional && (v === null || v === undefined || v === "")) return null;
  if (!isAmount(v, 0, MAX_RATE)) return `Rates are 0 to ${MAX_RATE}.`;
  return v as number;
}

/** What a set of rates from a date may say (`setCourtRates`, `previewCourtRates`). */
export interface CourtRatesInput {
  id?: number;
  from: unknown;
  offPeakRate: unknown;
  peakRate: unknown;
  memberOffPeakRate?: unknown;
  memberPeakRate?: unknown;
  activities?: unknown;
  /** `{ ownPeak, lights }` to set the court's own peak hours and lights fee from then too (lib/court-pricing.ts); absent or null leaves them. */
  peakLights?: unknown;
}

/** The set as given, checked: its date after today, its rates, its activities' and its peak hours and lights; else the refusal. */
function readRatesInput(court: Court, input: CourtRatesInput, today: string): Omit<CourtRateChange, "id"> | DatedRefusal {
  const from = readFrom(input.from, today);
  if (typeof from !== "string") return from;
  const off = readRate(input.offPeakRate, false);
  const peak = readRate(input.peakRate, false);
  const memberOff = readRate(input.memberOffPeakRate, true);
  const memberPeak = readRate(input.memberPeakRate, true);
  for (const r of [off, peak, memberOff, memberPeak]) if (typeof r === "string") return { ok: false, error: r };
  if (memberOff !== null && (memberOff as number) > (off as number)) return { ok: false, error: "The off-peak member rate is higher than the public one." };
  if (memberPeak !== null && (memberPeak as number) > (peak as number)) return { ok: false, error: "The peak member rate is higher than the public one." };

  // Its other activities' own rates then: each one it offers, both rates or neither (the court's).
  const offered = court.activities.filter((a) => a.sport !== court.sport).map((a) => a.sport);
  const given = input.activities === undefined || input.activities === null ? [] : input.activities;
  if (!Array.isArray(given)) return { ok: false, error: "activities is a list." };
  const activities: CourtActivity[] = [];
  for (const a of given as { sport?: unknown; offPeakRate?: unknown; peakRate?: unknown }[]) {
    if (typeof a?.sport !== "string" || !offered.includes(a.sport)) return { ok: false, error: "Unknown sport." };
    const o = readRate(a.offPeakRate, true);
    const p = readRate(a.peakRate, true);
    if (typeof o === "string") return { ok: false, error: o };
    if (typeof p === "string") return { ok: false, error: p };
    if ((o === null) !== (p === null)) return { ok: false, error: "Give both rates for an activity, or neither." };
    if (activities.some((x) => x.sport === a.sport)) return { ok: false, error: "Each activity once." };
    activities.push({ sport: a.sport, offPeakRate: o, peakRate: p });
  }

  // Its own peak hours and lights from then, checked as the court's own are (lib/court-pricing.ts), where the set carries them.
  let peakLights: CourtPeakLights | null = null;
  if (input.peakLights !== undefined && input.peakLights !== null) {
    if (typeof input.peakLights !== "object") return { ok: false, error: "Give the peak hours and lights as the court's own are given, or leave them out." };
    const raw = input.peakLights as { ownPeak?: unknown; lights?: unknown };
    const ownPeak = readOwnPeak(raw.ownPeak ?? null);
    if (!ownPeak.ok) return ownPeak;
    const lights = readLights(raw.lights ?? null);
    if (!lights.ok) return lights;
    peakLights = { ownPeak: ownPeak.value, lights: lights.value };
  }
  return {
    from,
    offPeakRate: off as number,
    peakRate: peak as number,
    memberOffPeakRate: memberOff as number | null,
    memberPeakRate: memberPeak as number | null,
    activities,
    peakLights,
  };
}

/**
 * Set a court's rates from a later date, or change rates set already (`id`):
 * off-peak, peak, the member rates and its other activities' own rates, as a
 * whole, and its own peak hours and lights fee from then where given
 * (`peakLights`). Bookings already made keep the price they were sold at.
 */
export async function setCourtRates(court: Court, input: CourtRatesInput): Promise<{ ok: true; change: CourtRateChange; was: string; now: string } | DatedRefusal> {
  await applyDueCourtChanges({ courtId: court.id });
  const today = await venueToday(court.venueId);
  const read = readRatesInput(court, input, today);
  if ("ok" in read) return read;
  const { from, activities, peakLights } = read;

  return withTransaction(async () => {
    const rows = await courtRows({ courtId: court.id });
    if (rows.length === 0) return { ok: false, error: "Court not found." };
    const all = courtChangesOf(rows[0].dated_changes).filter((c): c is { kind: "rates" } & CourtRateChange => c.kind === "rates");
    const editing = input.id !== undefined ? all.find((c) => c.id === input.id) : undefined;
    if (input.id !== undefined && !editing) return { ok: false, error: NOT_WAITING };
    if (all.some((c) => c.from === from && c.id !== input.id)) return { ok: false, error: `There is already a change from ${from}. Change that one instead.` };
    const change: CourtRateChange = { ...read, id: input.id ?? 0 };
    // What would have applied that day: the rates set from an earlier date, else today's.
    const earlier = changeOn(all.filter((c) => c.id !== input.id), from);
    const was: CourtRateChange | Court = editing ?? earlier ?? court;
    const db = getDb();
    let id = input.id;
    const p = peakLights?.ownPeak;
    const values = [
      from,
      change.offPeakRate,
      change.peakRate,
      change.memberOffPeakRate,
      change.memberPeakRate,
      JSON.stringify(activities),
      peakLights !== null,
      p?.weekday?.from ?? null,
      p?.weekday?.until ?? null,
      p?.weekend?.from ?? null,
      p?.weekend?.until ?? null,
      peakLights?.lights?.perHour ?? null,
      peakLights?.lights?.fromMin ?? null,
    ];
    if (editing)
      await db
        .prepare(
          `UPDATE court_changes SET from_date = ?, off_peak_rate = ?, peak_rate = ?, member_off_peak_rate = ?, member_peak_rate = ?, activity_rates = ?,
                  peak_lights = ?, peak_weekday_from_min = ?, peak_weekday_until_min = ?, peak_weekend_from_min = ?, peak_weekend_until_min = ?,
                  lights_fee = ?, lights_from_min = ?
            WHERE id = ? AND court_id = ? AND kind = 'rates'`
        )
        .run(...values, editing.id, court.id);
    else
      id = (
        (await db
          .prepare(
            `INSERT INTO court_changes (court_id, kind, from_date, off_peak_rate, peak_rate, member_off_peak_rate, member_peak_rate, activity_rates,
                                        peak_lights, peak_weekday_from_min, peak_weekday_until_min, peak_weekend_from_min, peak_weekend_until_min,
                                        lights_fee, lights_from_min)
             VALUES (?, 'rates', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
          )
          .get(court.id, ...values)) as { id: number }
      ).id;
    return {
      ok: true as const,
      change: { ...change, id: id! },
      was: describeRates({ ...was, activities: was.activities.filter((a) => a.sport !== court.sport), peakLights: peakLights ? peakLightsOn({ ...court, rateChanges: all.filter((c) => c.id !== input.id) }, from) : null }),
      now: describeRates(change),
    };
  });
}

/** One band of the preview: from `start` to `end` on the day, an hour costs `before` and, from the set's date, `after` (lights included). */
export interface PricePreviewBand {
  start: number;
  end: number;
  before: number;
  after: number;
  /** Of `after`, the lights an hour. */
  lights: number;
}

export interface PricePreviewDay {
  date: string;
  /** "weekday" or "weekend" (holidays are priced as the weekend). */
  kind: "weekday" | "weekend";
  closed: boolean;
  bands: PricePreviewBand[];
}

/**
 * What an hour on the court would cost from the set's date, beside what it costs that day without the set: the first
 * weekday and the first weekend day on or after it, hour by hour through its hours, hours at the same prices joined into
 * one band. Priced by the booking's own engine (lib/store.ts `quoteBooking`, its policy's pricing; a non-member, one
 * player, no last-minute price), so it is what a quote then says. Nothing is saved.
 */
export async function previewCourtRates(court: Court, input: CourtRatesInput): Promise<{ ok: true; days: PricePreviewDay[] } | DatedRefusal> {
  await applyDueCourtChanges({ courtId: court.id });
  const today = await venueToday(court.venueId);
  const read = readRatesInput(court, input, today);
  if ("ok" in read) return read;
  const { courtDay, getCourt, quoteBooking } = await import("./store");
  const { peakRules } = await import("./peak");
  const { courtFor } = await import("./court-activities");

  const stored = await getCourt(court.id);
  if (!stored) return { ok: false, error: "Court not found." };
  const rules = await peakRules(court.venueId);
  const others = (stored.rateChanges ?? []).filter((c) => c.id !== input.id);
  const before = courtFor({ ...stored, rateChanges: others }, stored.sport);
  const after = courtFor({ ...stored, rateChanges: [...others, { ...read, id: -1 }].sort((a, b) => a.from.localeCompare(b.from)) }, stored.sport);
  // The first weekday and the first weekend day (or holiday) from the set's date, within a fortnight.
  const isWeekend = (d: string) => rules.weekendDays.includes(dayOfWeek(d)) || rules.holidays.includes(d);
  const picks: { date: string; kind: "weekday" | "weekend" }[] = [];
  for (let i = 0; i < 14 && picks.length < 2; i++) {
    const d = addDays(read.from, i);
    const kind = isWeekend(d) ? "weekend" : "weekday";
    if (!picks.some((p) => p.kind === kind)) picks.push({ date: d, kind });
  }
  picks.sort((a, b) => a.date.localeCompare(b.date));
  const days: PricePreviewDay[] = [];
  for (const pick of picks) {
    const day = await courtDay(after, pick.date);
    if (day.closed || day.closeMin <= day.openMin) {
      days.push({ ...pick, closed: true, bands: [] });
      continue;
    }
    const bands: PricePreviewBand[] = [];
    for (let start = day.openMin; start + 60 <= day.closeMin; start += 60) {
      const span = { start, end: start + 60 };
      const was = quoteBooking(before, day.policy, pick.date, span, false, rules, undefined, 1, null);
      const now = quoteBooking(after, day.policy, pick.date, span, false, rules, undefined, 1, null);
      const last = bands[bands.length - 1];
      if (last && last.end === start && last.before === was.total && last.after === now.total && last.lights === now.lights) last.end = span.end;
      else bands.push({ start, end: span.end, before: was.total, after: now.total, lights: now.lights });
    }
    days.push({ ...pick, closed: false, bands });
  }
  return { ok: true, days };
}

/** A court's own hours on each date asked about, with its own hours set from dates as `changes` say. */
async function courtHoursOnDates(
  court: Court,
  changes: CourtHoursChange[],
  venue: DatedHours,
  dates: string[]
): Promise<Map<string, { openMin: number; closeMin: number; closed: boolean }>> {
  const policies = new Map<string, BookingPolicy>();
  const out = new Map<string, { openMin: number; closeMin: number; closed: boolean }>();
  for (const d of dates) {
    // Own hours are the same between one change's date and the next: one policy for each.
    const key = String(changeOn(changes, d)?.id ?? "none");
    if (!policies.has(key)) policies.set(key, (await policiesFor([{ id: court.id, venueId: court.venueId, sport: court.sport, hoursChanges: changes }], d)).get(court.id)!);
    out.set(d, policyHoursOn(policies.get(key)!, venue, d, court.id));
  }
  return out;
}

/** Compare special-date boundaries under the authoritative court hours, not just the venue's defaults.
 * Read both neighbours; ignore an unchanged legacy overlap, so unrelated corrections remain possible.
 */
async function specialBoundaryClash(court: Court, before: CourtHoursChange[], after: CourtHoursChange[], today: string): Promise<string | null> {
  const row = await venueRow(court.venueId);
  if (!row) return null;
  const dateHours = await dateHoursFrom(court.venueId, addDays(today, -1)) ?? [];
  const boundaries = [...new Set(dateHours.filter((d) => d.courtId === null || d.courtId === court.id).flatMap((d) => [d.date, addDays(d.date, 1)]))].filter((d) => d >= today);
  if (boundaries.length === 0) return null;
  const dates = [...new Set(boundaries.flatMap((d) => [addDays(d, -1), d]))];
  const venue = { ...storedOf(row), dateHours };
  const was = await courtHoursOnDates(court, before, venue, dates);
  const now = await courtHoursOnDates(court, after, venue, dates);
  const overlap = (hours: typeof was, date: string) => {
    const eve = hours.get(addDays(date, -1))!;
    const morning = hours.get(date)!;
    return eve.closed || morning.closed ? 0 : Math.max(0, eve.closeMin - 1440 - morning.openMin);
  };
  for (const date of boundaries) {
    if (overlap(now, date) > overlap(was, date)) return `The evening before ${date} runs past that day's opening on ${court.name}. Close earlier, or open later.`;
  }
  return null;
}

/** Bookings to come on a court inside its hours as `before` sets them and outside them as `after` does. */
async function strandedOnCourt(court: Court, before: CourtHoursChange[], after: CourtHoursChange[], today: string): Promise<StrandedBooking[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.date, b.start_min, b.end_min FROM bookings b
        WHERE b.court_id = ? AND b.date >= ? AND b.status = 'confirmed' AND b.class_id IS NULL
        ORDER BY b.date, b.start_min, b.code`
    )
    .all(court.id, today)) as { code: string; date: string; start_min: number; end_min: number }[];
  if (rows.length === 0) return [];
  const vrow = await venueRow(court.venueId);
  const dates = [...new Set(rows.map((r) => r.date))];
  // A date with hours of its own keeps them (lib/date-hours.ts).
  const dateHours = (await readDateHours([court.venueId], dates[0], dates[dates.length - 1])).get(court.venueId) ?? [];
  const venue: DatedHours = { ...(vrow ? storedOf(vrow) : { openMin: 0, closeMin: 1440 }), dateHours };
  const was = await courtHoursOnDates(court, before, venue, dates);
  const now = await courtHoursOnDates(court, after, venue, dates);
  return rows
    .filter((r) => {
      const a = was.get(r.date)!;
      const b = now.get(r.date)!;
      if (a.closed === b.closed && a.openMin === b.openMin && a.closeMin === b.closeMin) return false;
      return b.closed || r.start_min < b.openMin || r.end_min > b.closeMin;
    })
    .map((r) => ({ code: r.code, date: r.date, startMin: r.start_min, endMin: r.end_min, court: court.name }));
}

/**
 * Set a court's own hours from a later date (null: the venue's from then), or
 * change those set already (`id`). Refused while bookings already made on the
 * dates it changes fall outside them, listing every one.
 */
export async function setCourtHoursChange(
  court: Court,
  input: { id?: number; from: unknown; weekHours: unknown }
): Promise<{ ok: true; change: CourtHoursChange; now: string } | DatedRefusal> {
  await applyDueCourtChanges({ courtId: court.id });
  const today = await venueToday(court.venueId);
  const from = readFrom(input.from, today);
  if (typeof from !== "string") return from;
  const vrow = await venueRow(court.venueId);
  if (!vrow) return { ok: false, error: "Venue not found." };
  // Checked as a week of hours is checked, against the venue's usual hours from then.
  const usual = hoursFor(storedOf(vrow), from);
  const week = validateWeekHours(input.weekHours ?? null, usual);
  if (!week.ok) return week;
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof setCourtHoursChange>>>([court.venueId], async () => {
    const rows = await courtRows({ courtId: court.id });
    if (rows.length === 0) return { ok: false, error: "Court not found." };
    const before = courtChangesOf(rows[0].dated_changes)
      .filter((c): c is { kind: "hours" } & CourtHoursChange => c.kind === "hours")
      .map(({ kind: _kind, ...c }) => c);
    const editing = input.id !== undefined ? before.find((c) => c.id === input.id) : undefined;
    if (input.id !== undefined && !editing) return { ok: false, error: NOT_WAITING };
    if (before.some((c) => c.from === from && c.id !== input.id)) return { ok: false, error: `There is already a change from ${from}. Change that one instead.` };
    const change: CourtHoursChange = { id: input.id ?? -1, from, weekHours: week.week };
    const after = [...before.filter((c) => c.id !== input.id), change].sort((a, b) => a.from.localeCompare(b.from));
    const clash = await specialBoundaryClash(court, before, after, today);
    if (clash) return { ok: false, error: clash };
    const stranded = await strandedOnCourt(court, before, after, today);
    if (stranded.length > 0) return strandedRefusal(stranded);
    const db = getDb();
    const json = week.week ? JSON.stringify(week.week) : null;
    let id = input.id;
    if (editing) await db.prepare("UPDATE court_changes SET from_date = ?, week_hours = ? WHERE id = ? AND court_id = ? AND kind = 'hours'").run(from, json, editing.id, court.id);
    else
      id = ((await db.prepare("INSERT INTO court_changes (court_id, kind, from_date, week_hours) VALUES (?, 'hours', ?, ?) RETURNING id").get(court.id, from, json)) as { id: number }).id;
    return { ok: true as const, change: { ...change, id: id! }, now: week.week ? describeHours({ ...usual, weekHours: week.week }) : "the venue's hours" };
  });
}

/** Withdraw a court's change not yet in force; own hours only while no booking made under them would be left outside. */
export async function withdrawCourtChange(court: Court, id: number): Promise<{ ok: true; kind: "rates" | "hours"; from: string } | DatedRefusal> {
  await applyDueCourtChanges({ courtId: court.id });
  const today = await venueToday(court.venueId);
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof withdrawCourtChange>>>([court.venueId], async () => {
    const rows = await courtRows({ courtId: court.id });
    const all = rows.length ? courtChangesOf(rows[0].dated_changes) : [];
    const change = all.find((c) => c.id === id);
    if (!change) return { ok: false, error: NOT_WAITING };
    if (change.kind === "hours") {
      const before = all.filter((c): c is { kind: "hours" } & CourtHoursChange => c.kind === "hours").map(({ kind: _kind, ...c }) => c);
      const after = before.filter((c) => c.id !== id);
      const clash = await specialBoundaryClash(court, before, after, today);
      if (clash) return { ok: false, error: clash };
      const stranded = await strandedOnCourt(court, before, after, today);
      if (stranded.length > 0) return strandedRefusal(stranded);
    }
    await getDb().prepare("DELETE FROM court_changes WHERE id = ? AND court_id = ?").run(id, court.id);
    return { ok: true as const, kind: change.kind, from: change.from };
  });
}

/**
 * Change booking rules at any level (`updatePolicy`), refused while a booking
 * already made, on a court whose hours the change moves, would fall outside
 * them: the rules are saved in a transaction, every confirmed booking to come
 * at `venueIds` is measured against its court's hours before and after, and
 * the change is undone with each such booking listed, as narrowing hours from
 * a date is.
 */
export async function updatePolicyKeepingBookings(
  scope: Parameters<typeof updatePolicy>[0],
  changes: Record<string, unknown>,
  venueIds: number[]
): Promise<Awaited<ReturnType<typeof updatePolicy>> | DatedRefusal> {
  if (venueIds.length === 0) return updatePolicy(scope, changes);
  // What is booked is read, measured and the rules saved in ONE transaction (ADR 0069, B14), the empty case too: a booking made
  // while the rules are being changed either is among the bookings read here, or finds the new rules when it asks again in its own
  // transaction (`createBookingSeries`). Serializable, so never neither; one of them is run again.
  try {
    const { guardHoursEdit } = await import("./outages");
    return await guardHoursEdit<Awaited<ReturnType<typeof updatePolicyMeasured>>>(venueIds, () => updatePolicyMeasured(scope, changes, venueIds));
  } catch (err) {
    if (err instanceof StrandedUndo) return strandedRefusal(err.stranded);
    if (err instanceof SpecialBoundaryUndo) return { ok: false, error: err.message };
    throw err;
  }
}

/** Thrown inside the transaction to undo the rules just saved, with the bookings they would strand. */
class StrandedUndo extends Error {
  constructor(readonly stranded: StrandedBooking[]) {
    super("stranded");
  }
}

/** The effective overlaps at every future special-date boundary, for policy edits.
 * Read from the same transaction as the edit, including courts without bookings.
 */
async function policySpecialOverlaps(venueIds: number[], todays: Map<number, string>): Promise<Map<string, { minutes: number; message: string }>> {
  const { venueCourtHours } = await import("./store");
  const result = new Map<string, { minutes: number; message: string }>();
  for (const venueId of venueIds) {
    const today = todays.get(venueId)!;
    const specials = await dateHoursFrom(venueId, addDays(today, -1)) ?? [];
    const dates = [...new Set(specials.flatMap((d) => [d.date, addDays(d.date, 1)]))].filter((d) => d >= today);
    const days = new Map<string, Awaited<ReturnType<typeof venueCourtHours>>>();
    const day = async (date: string) => {
      if (!days.has(date)) days.set(date, await venueCourtHours(venueId, date));
      return days.get(date)!;
    };
    for (const date of dates) {
      const eve = await day(addDays(date, -1));
      const morning = new Map((await day(date)).map((h) => [h.court.id, h]));
      for (const h of eve) {
        const next = morning.get(h.court.id);
        if (!next || h.closed || next.closed) continue;
        const minutes = Math.max(0, h.closeMin - 1440 - next.openMin);
        if (minutes > 0) result.set(`${venueId}:${h.court.id}:${date}`, { minutes, message: `The evening before ${date} runs past that day's opening on ${h.court.name}. Close earlier, or open later.` });
      }
    }
  }
  return result;
}

class SpecialBoundaryUndo extends Error {}

async function updatePolicyMeasured(
  scope: Parameters<typeof updatePolicy>[0],
  changes: Record<string, unknown>,
  venueIds: number[]
): Promise<Awaited<ReturnType<typeof updatePolicy>> | DatedRefusal> {
  const todays = new Map<number, string>();
  for (const id of venueIds) todays.set(id, await venueToday(id));
  const earliest = [...todays.values()].sort()[0];
  const rows = ((await getDb()
    .prepare(
      `SELECT b.code, b.date, b.start_min, b.end_min, b.court_id, b.sport, c.name AS court, c.venue_id
         FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id IN (${venueIds.map(() => "?").join(",")}) AND b.date >= ? AND b.status = 'confirmed' AND b.class_id IS NULL
        ORDER BY b.date, b.start_min, c.name, b.code`
    )
    .all(...venueIds, earliest)) as { code: string; date: string; start_min: number; end_min: number; court_id: number; sport: string; court: string; venue_id: number }[]).filter(
    (r) => r.date >= (todays.get(r.venue_id) ?? earliest)
  );
  const beforeBoundaries = await policySpecialOverlaps(venueIds, todays);
  const { getCourt } = await import("./store");
  const courts = new Map<number, Court>();
  for (const id of new Set(rows.map((r) => r.court_id))) {
    const c = await getCourt(id);
    if (c) courts.set(id, c);
  }
  const venues = new Map<number, DatedHours>();
  // A date with hours of its own keeps them, whatever the rules become (lib/date-hours.ts).
  const special = await readDateHours(venueIds, earliest, rows.length ? rows[rows.length - 1].date : earliest);
  for (const id of venueIds) {
    const v = await venueRow(id);
    venues.set(id, { ...(v ? storedOf(v) : { openMin: 0, closeMin: 1440 }), dateHours: special.get(id) ?? [] });
  }
  // Each booking's hours, by its court, its activity and its date, as the rules stand when asked.
  const hoursNow = async () => {
    const out: ({ openMin: number; closeMin: number; closed: boolean } | null)[] = [];
    for (const r of rows) {
      const c = courts.get(r.court_id);
      if (!c) {
        out.push(null);
        continue;
      }
      const policy = (await policiesFor([{ id: c.id, venueId: c.venueId, sport: r.sport as Court["sport"], hoursChanges: c.hoursChanges }], r.date)).get(c.id)!;
      out.push(policyHoursOn(policy, venues.get(c.venueId)!, r.date, c.id));
    }
    return out;
  };
  const before = await hoursNow();
  const saved = await updatePolicy(scope, changes);
  if (!saved.ok) return saved;
  for (const [key, overlap] of await policySpecialOverlaps(venueIds, todays)) {
    if (overlap.minutes > (beforeBoundaries.get(key)?.minutes ?? 0)) throw new SpecialBoundaryUndo(overlap.message);
  }
  const after = await hoursNow();
  const stranded = rows
    .filter((r, i) => {
      const a = before[i];
      const b = after[i];
      if (!a || !b) return false;
      if (a.closed === b.closed && a.openMin === b.openMin && a.closeMin === b.closeMin) return false;
      return b.closed || r.start_min < b.openMin || r.end_min > b.closeMin;
    })
    .map((r) => ({ code: r.code, date: r.date, startMin: r.start_min, endMin: r.end_min, court: r.court }));
  // The rules saved above are undone with this transaction, with every booking they would strand listed.
  if (stranded.length > 0) throw new StrandedUndo(stranded);
  return saved;
}
