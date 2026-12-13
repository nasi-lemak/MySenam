import { getDb, withTransaction } from "./db";
import { DAY_MINUTES, formatMinute, instantOf, merge, type Span } from "./interval";
import { addDays, isValidDateString, todayISO } from "./time";
import { venueZoneOf } from "./zones";
import { validateUsualHours, type DateHours } from "./week-hours";

/**
 * Special opening hours for one date only (migration 0399, ADR 0104,
 * docs/features/booking.md#special-hours-for-one-date): 25 December from noon
 * to 10 PM, a late opening, an early close for a staff shortage, a private
 * event, or opening on a weekday the venue is usually closed. One row is one
 * date, for the whole venue or for one resource; on that date it replaces the
 * hours that would otherwise apply, a resource's own row before the whole
 * venue's (lib/week-hours.ts `specialOn`), and the next day keeps its usual
 * hours. Every path that reads a court's day reads them (lib/store.ts
 * `courtDays`, `venueHours`, `getVenueClosure`), so the grid, search,
 * booking online, at the counter and through the API, weekly series, moves,
 * classes and waiting lists all answer for the date by them.
 *
 * Before saving, a manager is shown what the change does to the day: each
 * resource's hours before and after, the time newly open and newly shut, and
 * every commitment outside the new hours. Saving never cancels, moves or
 * refunds anything: while a booking, lesson or class to come would fall
 * outside the hours it is refused, listing each, for staff to move or cancel
 * through the usual screens first (as narrowing the hours is, ADR 0069). Live
 * waiting-list offers for time no longer open are let go (the entry goes back
 * to waiting), as a closed day lets them go.
 */

type Row = { id: number; venue_id: number; date: string; court_id: number | null; open_min: number; close_min: number; reason: string | null };

const toHours = (r: Row): DateHours => ({
  id: Number(r.id),
  date: r.date,
  courtId: r.court_id === null ? null : Number(r.court_id),
  openMin: Number(r.open_min),
  closeMin: Number(r.close_min),
  reason: r.reason,
});

/** The hours for single dates of these venues from `from` to `to`, by venue, in date order. */
export async function readDateHours(venueIds: number[], from: string, to: string = from): Promise<Map<number, DateHours[]>> {
  const out = new Map<number, DateHours[]>();
  if (venueIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT id, venue_id, date, court_id, open_min, close_min, reason FROM venue_date_hours
        WHERE venue_id = ANY(?::int[]) AND date >= ? AND date <= ? ORDER BY date, id`
    )
    .all(venueIds, from, to)) as Row[];
  for (const r of rows) {
    const list = out.get(Number(r.venue_id)) ?? [];
    list.push(toHours(r));
    out.set(Number(r.venue_id), list);
  }
  return out;
}

/** Whether a venue has hours of its own for this date, for any of it. */
export async function anyDateHours(venueId: number, date: string): Promise<boolean> {
  return !!(await getDb().prepare("SELECT 1 FROM venue_date_hours WHERE venue_id = ? AND date = ? LIMIT 1").get(venueId, date));
}

/** Hours for one date as listed: with the resource's name (null: the whole venue). */
export interface DateHoursListed extends DateHours {
  court: string | null;
}

/** A venue's hours for single dates from `from` (to `to`), the whole venue's first on each date, then by resource. */
export async function listDateHours(venueId: number, from: string, to?: string): Promise<DateHoursListed[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT h.id, h.venue_id, h.date, h.court_id, h.open_min, h.close_min, h.reason, c.name AS court
         FROM venue_date_hours h LEFT JOIN courts c ON c.id = h.court_id
        WHERE h.venue_id = ? AND h.date >= ? AND (?::text IS NULL OR h.date <= ?)
        ORDER BY h.date, h.court_id NULLS FIRST, c.name, h.id`
    )
    .all(venueId, from, to ?? null, to ?? null)) as (Row & { court: string | null })[];
  return rows.map((r) => ({ ...toHours(r), court: r.court }));
}

// ------------------------------------------------------------ what a change does to the day

/** Something already on the day that the new hours touch. */
export interface DayCommitment {
  kind: "booking" | "lesson" | "class" | "block" | "outage" | "offer";
  /** The booking's code, the class's name, a block's reason; empty where there is none. */
  ref: string;
  courtId: number;
  court: string;
  startMin: number;
  endMin: number;
  /**
   * `move_or_cancel`: to be played and outside the new hours, so the hours are not saved until staff move or cancel it.
   * `let_go`: a waiting-list offer for time no longer open, let go when saved (the entry waits again).
   * `none`: nothing to do (a block or an out-of-service court in time that is shut anyway).
   */
  action: "move_or_cancel" | "let_go" | "none";
}

/** One resource's day, before and after. */
export interface DayChange {
  courtId: number;
  court: string;
  /** null: shut all day. */
  before: Span | null;
  after: Span | null;
  newlyOpen: Span[];
  newlyShut: Span[];
}

export interface DateHoursPreview {
  date: string;
  /** Each resource whose day changes; one that keeps its hours is not listed. */
  changes: DayChange[];
  /** What is on the day outside the new hours. */
  affected: DayCommitment[];
  /** Something must be moved or cancelled before the hours can be saved. */
  actionNeeded: boolean;
}

export type DateHoursRefusal = { ok: false; error: string; preview?: DateHoursPreview };

const NO_VENUE = "Venue not found.";
const NOT_SET = "Those special hours are not set.";
const STRANDED = "Something already booked falls outside those hours. Move or cancel it first, then save again.";

/** What a manager asks for: a date, its hours, and the resources (none: the whole venue). */
export interface DateHoursAsked {
  date: unknown;
  openMin: unknown;
  closeMin: unknown;
  courtIds?: unknown;
  reason?: unknown;
}

interface Asked {
  date: string;
  openMin: number;
  closeMin: number;
  /** null: the whole venue. */
  courtIds: number[] | null;
  reason: string | null;
}

const without = (a: Span | null, b: Span | null): Span[] => {
  if (!a) return [];
  if (!b) return [a];
  return [
    { start: a.start, end: Math.min(a.end, b.start) },
    { start: Math.max(a.start, b.end), end: a.end },
  ].filter((s) => s.end > s.start);
};
const spanOf = (h: { openMin: number; closeMin: number; closed: boolean }): Span | null => (h.closed ? null : { start: h.openMin, end: h.closeMin });
const same = (a: Span | null, b: Span | null) => (a === null ? b === null : b !== null && a.start === b.start && a.end === b.end);

async function venueRow(venueId: number): Promise<{ id: number; time_zone: string | null; lat: number | null; lng: number | null } | undefined> {
  return (await getDb().prepare("SELECT id, time_zone, lat, lng FROM venues WHERE id = ?").get(venueId)) as
    | { id: number; time_zone: string | null; lat: number | null; lng: number | null }
    | undefined;
}

/** Effective overlaps at special-date boundaries, including court overrides and courts with no bookings.
 * Called before and after an hours edit, within its transaction.
 */
export async function specialHoursOverlaps(venueIds: number[]): Promise<Map<string, { minutes: number; message: string }>> {
  const result = new Map<string, { minutes: number; message: string }>();
  if (venueIds.length === 0) return result;
  const { venueCourtHours } = await import("./store");
  for (const venueId of venueIds) {
    const row = await venueRow(venueId);
    if (!row) continue;
    const today = todayISO(venueZoneOf(row));
    const specials = (await readDateHours([venueId], addDays(today, -1), "9999-12-30")).get(venueId) ?? [];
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
        const minutes = Math.max(0, h.closeMin - DAY_MINUTES - next.openMin);
        if (minutes > 0) result.set(`${venueId}:${h.court.id}:${date}`, { minutes, message: `The evening before ${date} runs past that day's opening on ${h.court.name}. Close earlier, or open later.` });
      }
    }
  }
  return result;
}

/** The request read and checked, short of what is on the day. */
async function readAsked(venueId: number, input: DateHoursAsked, today: string): Promise<Asked | DateHoursRefusal> {
  if (typeof input.date !== "string" || !isValidDateString(input.date)) return { ok: false, error: "A valid date is required." };
  if (input.date < today) return { ok: false, error: "Special hours are for today or a later date." };
  const hours = validateUsualHours(input.openMin, input.closeMin);
  if (!hours.ok) return hours;
  let courtIds: number[] | null = null;
  if (input.courtIds !== undefined && input.courtIds !== null && !(Array.isArray(input.courtIds) && input.courtIds.length === 0)) {
    if (!Array.isArray(input.courtIds) || !input.courtIds.every((id) => Number.isInteger(id) && (id as number) > 0))
      return { ok: false, error: "Choose the courts these hours are for, or the whole venue." };
    courtIds = [...new Set(input.courtIds as number[])];
    const mine = (await getDb().prepare("SELECT id FROM courts WHERE venue_id = ? AND id = ANY(?::int[])").all(venueId, courtIds)) as { id: number }[];
    if (mine.length !== courtIds.length) return { ok: false, error: "Choose the courts these hours are for, or the whole venue." };
  }
  if (input.reason !== undefined && input.reason !== null && typeof input.reason !== "string") return { ok: false, error: "Keep the reason to 120 characters." };
  const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim() : null;
  if (reason && reason.length > 120) return { ok: false, error: "Keep the reason to 120 characters." };
  return { date: input.date, openMin: input.openMin as number, closeMin: input.closeMin as number, courtIds, reason };
}

/** The date's hours as they would be with `asked` saved: its rows replacing those for the same scope. */
function withAsked(stored: DateHours[], asked: Asked): DateHours[] {
  const scope = asked.courtIds;
  const kept = stored.filter((h) => h.date !== asked.date || (scope === null ? h.courtId !== null : h.courtId === null || !scope.includes(h.courtId)));
  const added: DateHours[] = (scope ?? [null]).map((courtId) => ({ id: 0, date: asked.date, courtId, openMin: asked.openMin, closeMin: asked.closeMin, reason: asked.reason }));
  return [...kept, ...added];
}

/**
 * Each resource's day on `date` with the hours for single dates as `before` and as `after`, and what is on it that
 * `after` leaves outside: the preview a manager sees, and the check a save and a removal make in their transaction.
 * Neighbouring days are checked too: the evening before may not run into the new opening, nor the new hours into the
 * next day's opening.
 */
async function dayUnder(
  venueId: number,
  date: string,
  before: DateHours[],
  after: DateHours[],
  zone: string
): Promise<{ preview: DateHoursPreview; clash: string | null }> {
  const { venueCourtHours } = await import("./store");
  const was = await venueCourtHours(venueId, date, before);
  const now = await venueCourtHours(venueId, date, after);
  const changes: DayChange[] = [];
  for (const w of was) {
    const n = now.find((x) => x.court.id === w.court.id)!;
    const b = spanOf(w);
    const a = spanOf(n);
    if (same(b, a)) continue;
    changes.push({ courtId: w.court.id, court: w.court.name, before: b, after: a, newlyOpen: without(a, b), newlyShut: without(b, a) });
  }

  // Where the new day meets its neighbours, for every resource whose day changes.
  let clash: string | null = null;
  if (changes.length > 0) {
    // Each neighbour by its own hours, its own special ones included.
    const eve = await venueCourtHours(venueId, addDays(date, -1));
    const next = await venueCourtHours(venueId, addDays(date, 1));
    for (const c of changes) {
      if (!c.after) continue;
      const e = eve.find((x) => x.court.id === c.courtId);
      if (e && !e.closed && e.closeMin - DAY_MINUTES > c.after.start) {
        clash = `The evening before runs past ${formatMinute(c.after.start)} on ${c.court}. Open later, or close the evening before earlier.`;
        break;
      }
      const t = next.find((x) => x.court.id === c.courtId);
      if (t && !t.closed && c.after.end - DAY_MINUTES > t.openMin) {
        clash = `Those hours run past the next day's opening on ${c.court}. Close earlier, or open the next day later.`;
        break;
      }
    }
  }

  const affected = changes.length > 0 ? await onTheDay(venueId, date, changes, zone) : [];
  return { preview: { date, changes, affected, actionNeeded: affected.some((a) => a.action === "move_or_cancel") }, clash };
}

/** What is on the day, on the resources whose day changes, that the new hours leave outside. */
async function onTheDay(venueId: number, date: string, changes: DayChange[], zone: string): Promise<DayCommitment[]> {
  const db = getDb();
  const ids = changes.map((c) => c.courtId);
  const name = new Map(changes.map((c) => [c.courtId, c.court]));
  const after = new Map(changes.map((c) => [c.courtId, c.after]));
  const outside = (courtId: number, s: Span) => {
    const a = after.get(courtId);
    return !a || s.start < a.start || s.end > a.end;
  };
  // What has been played is history: never in the way, and never listed (as a closed day leaves it, ADR 0053).
  const now = Date.now();
  const toCome = (end: number) => instantOf(date, end, zone).getTime() > now;
  const out: DayCommitment[] = [];

  const bookings = (await db
    .prepare(
      `SELECT b.code, b.court_id, b.start_min, b.end_min, b.coach_id FROM bookings b
        WHERE b.court_id = ANY(?::int[]) AND b.date = ? AND b.status = 'confirmed' AND b.class_id IS NULL
        ORDER BY b.start_min, b.code`
    )
    .all(ids, date)) as { code: string; court_id: number; start_min: number; end_min: number; coach_id: number | null }[];
  for (const b of bookings)
    if (toCome(b.end_min) && outside(b.court_id, { start: b.start_min, end: b.end_min }))
      out.push({ kind: b.coach_id ? "lesson" : "booking", ref: b.code, courtId: b.court_id, court: name.get(b.court_id)!, startMin: b.start_min, endMin: b.end_min, action: "move_or_cancel" });

  const classes = (await db
    .prepare("SELECT id, name, court_id, start_min, end_min FROM classes WHERE court_id = ANY(?::int[]) AND date = ? AND status = 'scheduled' ORDER BY start_min, id")
    .all(ids, date)) as { id: number; name: string; court_id: number; start_min: number; end_min: number }[];
  for (const c of classes)
    if (toCome(c.end_min) && outside(c.court_id, { start: c.start_min, end: c.end_min }))
      out.push({ kind: "class", ref: c.name, courtId: c.court_id, court: name.get(c.court_id)!, startMin: c.start_min, endMin: c.end_min, action: "move_or_cancel" });

  // Blocks (maintenance, a tournament's or league's hold, a ladder's) in time that is shut anyway: nothing to do.
  const blocks = (await db
    .prepare("SELECT court_id, start_min, end_min, reason FROM blocks WHERE court_id = ANY(?::int[]) AND date = ? ORDER BY start_min, id")
    .all(ids, date)) as { court_id: number; start_min: number; end_min: number; reason: string | null }[];
  for (const b of blocks)
    if (toCome(b.end_min) && outside(b.court_id, { start: b.start_min, end: b.end_min }))
      out.push({ kind: "block", ref: b.reason ?? "", courtId: b.court_id, court: name.get(b.court_id)!, startMin: b.start_min, endMin: b.end_min, action: "none" });

  // A court out of service that day stays out, whatever its hours: nothing opens it.
  const outages = (await db
    .prepare("SELECT court_id, reason FROM court_outages WHERE court_id = ANY(?::int[]) AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?) ORDER BY court_id, id")
    .all(ids, date, date)) as { court_id: number; reason: string | null }[];
  for (const o of outages) {
    const a = after.get(o.court_id);
    out.push({ kind: "outage", ref: o.reason ?? "", courtId: o.court_id, court: name.get(o.court_id)!, startMin: a?.start ?? 0, endMin: a?.end ?? 0, action: "none" });
  }

  // Live waiting-list offers for time that will not be open: let go when saved.
  const offers = (await db
    .prepare(
      `SELECT court_id, start_min, end_min FROM waitlist
        WHERE court_id = ANY(?::int[]) AND date = ? AND status = 'offered' AND start_min IS NOT NULL ORDER BY start_min, id`
    )
    .all(ids, date)) as { court_id: number; start_min: number; end_min: number }[];
  for (const o of offers)
    if (outside(o.court_id, { start: o.start_min, end: o.end_min }))
      out.push({ kind: "offer", ref: "", courtId: o.court_id, court: name.get(o.court_id)!, startMin: o.start_min, endMin: o.end_min, action: "let_go" });
  return out;
}

/** What saving these hours would do to the day, without saving them. */
export async function previewDateHours(venueId: number, input: DateHoursAsked): Promise<{ ok: true; preview: DateHoursPreview; clash: string | null } | DateHoursRefusal> {
  const row = await venueRow(venueId);
  if (!row) return { ok: false, error: NO_VENUE };
  const zone = venueZoneOf(row);
  const asked = await readAsked(venueId, input, todayISO(zone));
  if ("ok" in asked) return asked;
  if (await getDb().prepare("SELECT 1 FROM venue_closures WHERE venue_id = ? AND date = ?").get(venueId, asked.date))
    return { ok: false, error: "The venue is closed that day. Open it again first, or choose another date." };
  const stored = (await readDateHours([venueId], asked.date)).get(venueId) ?? [];
  const { preview, clash } = await dayUnder(venueId, asked.date, stored, withAsked(stored, asked), zone);
  return { ok: true, preview, clash };
}

/**
 * Save hours for one date: the whole venue's, or each chosen resource's (replacing what that scope had for the date).
 * Checked, read against what is on the day and written in one transaction, as narrowing the hours is (ADR 0069): a
 * booking made at the same moment is either among those listed, or finds the new hours in its own transaction.
 * Refused, with the preview, while anything to be played would fall outside; nothing is cancelled, moved or refunded.
 */
export async function setDateHours(
  venueId: number,
  input: DateHoursAsked
): Promise<{ ok: true; saved: DateHours[]; preview: DateHoursPreview; offersLetGo: number } | DateHoursRefusal> {
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof setDateHours>>>([venueId], async () => {
    const row = await venueRow(venueId);
    if (!row) return { ok: false, error: NO_VENUE };
    const zone = venueZoneOf(row);
    const asked = await readAsked(venueId, input, todayISO(zone));
    if ("ok" in asked) return asked;
    const db = getDb();
    if (await db.prepare("SELECT 1 FROM venue_closures WHERE venue_id = ? AND date = ?").get(venueId, asked.date))
      return { ok: false, error: "The venue is closed that day. Open it again first, or choose another date." };
    const stored = (await readDateHours([venueId], asked.date)).get(venueId) ?? [];
    const { preview, clash } = await dayUnder(venueId, asked.date, stored, withAsked(stored, asked), zone);
    if (clash) return { ok: false, error: clash, preview };
    if (preview.actionNeeded) return { ok: false, error: STRANDED, preview };

    const saved: DateHours[] = [];
    for (const courtId of asked.courtIds ?? [null]) {
      const existing = stored.find((h) => h.courtId === courtId);
      if (existing) {
        await db
          .prepare("UPDATE venue_date_hours SET open_min = ?, close_min = ?, reason = ? WHERE id = ? AND venue_id = ?")
          .run(asked.openMin, asked.closeMin, asked.reason, existing.id, venueId);
        saved.push({ ...existing, openMin: asked.openMin, closeMin: asked.closeMin, reason: asked.reason });
      } else {
        const made = (await db
          .prepare("INSERT INTO venue_date_hours (venue_id, date, court_id, open_min, close_min, reason) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
          .get(venueId, asked.date, courtId, asked.openMin, asked.closeMin, asked.reason)) as { id: number };
        saved.push({ id: Number(made.id), date: asked.date, courtId, openMin: asked.openMin, closeMin: asked.closeMin, reason: asked.reason });
      }
    }
    const offersLetGo = await letGoOffers(asked.date, preview);
    return { ok: true, saved, preview, offersLetGo };
  });
}

/**
 * Take hours for one date away (`ids`, of one venue): the date goes back to its usual hours. Refused, listing each,
 * while anything to be played (booked under the special hours) would fall outside the usual ones.
 */
export async function removeDateHours(
  venueId: number,
  ids: number[]
): Promise<{ ok: true; removed: DateHours[]; preview: DateHoursPreview | null } | DateHoursRefusal> {
  const { guardHoursEdit } = await import("./outages");
  return guardHoursEdit<Awaited<ReturnType<typeof removeDateHours>>>([venueId], async () => {
    const row = await venueRow(venueId);
    if (!row) return { ok: false, error: NO_VENUE };
    const zone = venueZoneOf(row);
    const wanted = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    if (wanted.length === 0) return { ok: false, error: NOT_SET };
    const rows = (await getDb()
      .prepare("SELECT id, venue_id, date, court_id, open_min, close_min, reason FROM venue_date_hours WHERE venue_id = ? AND id = ANY(?::int[])")
      .all(venueId, wanted)) as Row[];
    if (rows.length !== wanted.length) return { ok: false, error: NOT_SET };
    const removed = rows.map(toHours);
    const dates = [...new Set(removed.map((h) => h.date))];
    // A day gone by is history: its hours stay as they were.
    if (dates.some((d) => d < todayISO(zone))) return { ok: false, error: "Special hours are for today or a later date." };
    let last: DateHoursPreview | null = null;
    for (const date of dates) {
      const stored = (await readDateHours([venueId], date)).get(venueId) ?? [];
      const after = stored.filter((h) => !wanted.includes(h.id));
      const { preview, clash } = await dayUnder(venueId, date, stored, after, zone);
      if (clash) return { ok: false, error: clash, preview };
      if (preview.actionNeeded) return { ok: false, error: STRANDED, preview };
      last = preview;
      await letGoOffers(date, preview);
    }
    await getDb().prepare("DELETE FROM venue_date_hours WHERE venue_id = ? AND id = ANY(?::int[])").run(venueId, wanted);
    return { ok: true, removed, preview: last };
  });
}

/** Let go the live offers for time the new hours shut (lib/store.ts `withdrawOffers`): the entries wait again. */
async function letGoOffers(date: string, preview: DateHoursPreview): Promise<number> {
  const { withdrawOffers } = await import("./store");
  let n = 0;
  for (const c of preview.changes) {
    const shut = merge(c.after ? [{ start: 0, end: c.after.start }, { start: c.after.end, end: 2 * DAY_MINUTES }] : [{ start: 0, end: 2 * DAY_MINUTES }]);
    for (const span of shut) n += await withdrawOffers({ courtIds: [c.courtId] }, date, date, span);
  }
  return n;
}

/** One line for the activity log: 2026-12-25, the whole venue (or Court 1, Court 2): 12:00 PM–10:00 PM (Christmas). */
export function describeDateHours(h: { date: string; openMin: number; closeMin: number; reason: string | null }, where: string): string {
  return `${h.date}, ${where}: ${formatMinute(h.openMin)}–${formatMinute(h.closeMin)}${h.reason ? ` (${h.reason.slice(0, 80)})` : ""}`;
}
