import { getDb } from "./db";
import { reversalsOf, reversibility, REVERSAL_WINDOW_MINUTES, type Reversal } from "./entry-reversals";
import type { ErrorCode } from "./i18n";
import { instantOf } from "./interval";
import { shortAdultName } from "./short-name";
import { venueSuspension, type SuspensionKind } from "./suspensions";
import { addDays, isValidDateString } from "./time";

/**
 * The front desk's recent door events (docs/features/venue-operations.md#recent-door-events; ADR 0105): what the venue's
 * doors, turnstiles and gates were answered (`entry_device_events`, ADR 0090) and the admissions staff reversed
 * (`entry_reversals`, lib/entry-reversals.ts), newest first, a page at a time, for the venue's own staff (desk and managers).
 *
 * Kinds, as far as the data says them: **granted** (an allowed check: let in on the record, or only asked), **denied** (with
 * its reason code, said in words on the screen), **exit** (a door told MySenam the person went out), **reversed** (staff
 * reversed the admission). Not known to MySenam, so never shown: whether a person actually went through (no door reports a
 * passage), an answer the door never received (*outcome unknown* is the gateway's own judgement), a gateway that could not
 * reach MySenam, or a lock's or turnstile's own feedback. A granted admission is therefore always shown as unconfirmed.
 *
 * **Never shown:** a credential (none is kept), a PIN, a token, a phone number or an email. A person is their first name and
 * initial; a booking its code; a child admitted at the desk is never on a door's list (a door lets no child in).
 *
 * Kept as the door log is (180 days, lib/privacy.ts); a reversal goes with its entry.
 */

export const DOOR_EVENT_KINDS = ["granted", "denied", "exit", "reversed"] as const;
export type DoorEventKind = (typeof DOOR_EVENT_KINDS)[number];
export const DOOR_EVENTS_PAGE = 50;

export interface DoorEvent {
  /** `d<id>` for a door's answer, `r<id>` for a reversal: unique across both. */
  id: string;
  kind: DoorEventKind;
  at: string;
  door: { id: number; name: string } | null;
  /** The key that asked, by its name (a gateway's keys carry the gateway's name). */
  keyName: string | null;
  /** A door's reason code (lib/entry-devices.ts `REASONS`), or a reversal's reason (lib/entry-reversals.ts `REVERSAL_REASONS`). */
  reason: string;
  /** A granted check that let them in on the record (an entry or a booking's arrival); false where it only asked, or they were in. */
  recorded: boolean;
  /** First name and initial; null where nobody was found. */
  person: string | null;
  bookingCode: string | null;
  entryId: number | null;
  /** The admission's reversal, on a granted event reversed since and on the reversal itself. */
  reversal: Reversal | null;
  /** A granted admission staff may reverse now, until when; or why not (null: not an admission that could be). */
  reversible: { until: string } | { why: ErrorCode } | null;
}

export interface DoorEventsQuery {
  kind?: DoorEventKind | null;
  door?: number | null;
  /** The venue's day (YYYY-MM-DD); with `fromMin`/`toMin` the minutes of it (0–1440). */
  date: string;
  fromMin?: number | null;
  toMin?: number | null;
  /** The `next` of the page before. */
  before?: string | null;
  limit?: number;
}

export interface DoorEventsPage {
  events: DoorEvent[];
  next: string | null;
  /** The venue's suspension's kind now, if any: what its doors do meanwhile (ADR 0105). */
  suspension: SuspensionKind | null;
  reversalMinutes: number;
}

/** The `next` of a page: the last event's moment, source and id. */
const cursorOf = (at: string, src: string, id: number) => Buffer.from(`${at}|${src}|${id}`, "utf8").toString("base64url");
export function readDoorCursor(raw: string): { at: string; src: "d" | "r"; id: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|([dr])\|(\d{1,12})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  return m ? { at: m[1], src: m[2] as "d" | "r", id: Number(m[3]) } : null;
}

interface Row {
  src: "d" | "r";
  id: number;
  at: unknown;
  action: string;
  allowed: boolean;
  reason: string;
  recorded: boolean;
  court_id: number | null;
  key_id: number | null;
  user_id: number | null;
  booking_id: number | null;
  entry_id: number | null;
  /** The moment to the microsecond, for the cursor (a page never splits two events in one millisecond). */
  at_exact: string;
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** Validated query parts, or the reason the query is wrong. */
export function doorEventsQuery(params: URLSearchParams, today: string): DoorEventsQuery | { error: string } {
  const kind = params.get("kind");
  if (kind && !(DOOR_EVENT_KINDS as readonly string[]).includes(kind)) return { error: "kind is granted, denied, exit or reversed." };
  const doorRaw = params.get("door");
  const door = doorRaw ? Number(doorRaw) : null;
  if (door !== null && (!Number.isInteger(door) || door <= 0)) return { error: "door is a court's id." };
  const date = params.get("date") ?? today;
  if (!isValidDateString(date)) return { error: "date is YYYY-MM-DD." };
  const minute = (name: string): number | null | false => {
    const raw = params.get(name);
    if (raw === null || raw === "") return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
    const v = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    return Number.isInteger(v) && v >= 0 && v <= 1440 ? v : false;
  };
  const fromMin = minute("from");
  const toMin = minute("to");
  if (fromMin === false || toMin === false) return { error: "from and to are times of day (HH:MM)." };
  const before = params.get("before");
  if (before && !readDoorCursor(before)) return { error: "before must be the next value of an earlier page." };
  return { kind: (kind as DoorEventKind) || null, door, date, fromMin, toMin, before };
}

/** One page of the venue's door events, newest first, with each person said as first name and initial. */
export async function doorEvents(venueId: number, zone: string, q: DoorEventsQuery, now: Date = new Date()): Promise<DoorEventsPage> {
  const db = getDb();
  const limit = Math.max(1, Math.min(DOOR_EVENTS_PAGE, Math.floor(q.limit ?? DOOR_EVENTS_PAGE)));
  const from = q.fromMin != null ? instantOf(q.date, q.fromMin, zone) : instantOf(q.date, 0, zone);
  const to = q.toMin != null ? instantOf(q.date, q.toMin, zone) : instantOf(addDays(q.date, 1), 0, zone);
  const where = ["x.at >= ?::timestamptz", "x.at < ?::timestamptz"];
  const args: unknown[] = [from.toISOString(), to.toISOString()];
  if (q.kind === "granted") where.push("x.src = 'd' AND x.action = 'check' AND x.allowed");
  else if (q.kind === "denied") where.push("x.src = 'd' AND x.action = 'check' AND NOT x.allowed");
  else if (q.kind === "exit") where.push("x.src = 'd' AND x.action = 'exit'");
  else if (q.kind === "reversed") where.push("x.src = 'r'");
  if (q.door) {
    where.push("x.court_id = ?");
    args.push(q.door);
  }
  const cursor = q.before ? readDoorCursor(q.before) : null;
  if (cursor) {
    where.push("(x.at, x.src, x.id) < (?::timestamptz, ?, ?)");
    args.push(cursor.at, cursor.src, cursor.id);
  }
  const rows = (await db
    .prepare(
      `SELECT x.*, to_char(x.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_exact FROM (
         SELECT 'd' AS src, d.id, d.at, d.action, d.allowed, d.reason, d.recorded, d.court_id, d.key_id, d.user_id, d.booking_id, d.entry_id
           FROM entry_device_events d WHERE d.venue_id = ?
         UNION ALL
         SELECT 'r' AS src, r.id, r.at, 'reverse' AS action, TRUE AS allowed, r.reason, FALSE AS recorded, e.court_id, NULL AS key_id, e.user_id, NULL AS booking_id, r.entry_id
           FROM entry_reversals r JOIN entries e ON e.id = r.entry_id WHERE r.venue_id = ?
       ) x WHERE ${where.join(" AND ")} ORDER BY x.at DESC, x.src DESC, x.id DESC LIMIT ?`
    )
    .all(venueId, venueId, ...args, limit + 1)) as Row[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit);

  // Names in a few queries for the page: doors, keys (with their gateway), entries, bookings and accounts.
  const uniq = (xs: (number | null)[]) => [...new Set(xs.filter((x): x is number => x !== null))];
  const list = (xs: number[]) => xs.map(() => "?").join(",");
  const courtIds = uniq(page.map((r) => r.court_id));
  const doors = new Map(
    courtIds.length
      ? ((await db.prepare(`SELECT id, name FROM courts WHERE venue_id = ? AND id IN (${list(courtIds)})`).all(venueId, ...courtIds)) as { id: number; name: string }[]).map((c) => [c.id, c])
      : []
  );
  const keyIds = uniq(page.map((r) => r.key_id));
  const keys = new Map(
    keyIds.length
      ? ((await db.prepare(`SELECT id, name FROM venue_api_keys WHERE venue_id = ? AND id IN (${list(keyIds)})`).all(venueId, ...keyIds)) as { id: number; name: string }[]).map((k) => [k.id, k.name])
      : []
  );
  const entryIds = uniq(page.map((r) => r.entry_id));
  const entries = new Map(
    entryIds.length
      ? ((await db.prepare(`SELECT id, name, takes_part_as FROM entries WHERE venue_id = ? AND id IN (${list(entryIds)})`).all(venueId, ...entryIds)) as { id: number; name: string; takes_part_as: string }[]).map((e) => [e.id, e])
      : []
  );
  const bookingIds = uniq(page.map((r) => r.booking_id));
  const bookings = new Map(
    bookingIds.length
      ? ((await db
          .prepare(`SELECT b.id, b.code, b.name FROM bookings b JOIN courts c ON c.id = b.court_id WHERE c.venue_id = ? AND b.id IN (${list(bookingIds)})`)
          .all(venueId, ...bookingIds)) as { id: number; code: string; name: string }[]).map((b) => [b.id, b])
      : []
  );
  const userIds = uniq(page.map((r) => r.user_id));
  const users = new Map(
    userIds.length ? ((await db.prepare(`SELECT id, name FROM users WHERE id IN (${list(userIds)})`).all(...userIds)) as { id: number; name: string }[]).map((u) => [u.id, u.name]) : []
  );
  const reversals = await reversalsOf(entryIds);
  // Only an admission recorded within the window can still be reversed: asked for those alone.
  const windowStart = now.getTime() - REVERSAL_WINDOW_MINUTES * 60_000;
  const recent = uniq(page.filter((r) => r.src === "d" && r.action === "check" && r.allowed && r.recorded && Date.parse(iso(r.at)) >= windowStart).map((r) => r.entry_id));
  const open = await reversibility(venueId, recent, now);

  const short = (name: string | undefined | null) => (name ? shortAdultName(name) : null);
  const events = page.map((r): DoorEvent => {
    const entry = r.entry_id !== null ? entries.get(r.entry_id) : undefined;
    const booking = r.booking_id !== null ? bookings.get(r.booking_id) : undefined;
    // A participant's entry names nobody here; the door lets none in, so this is only a guard.
    const person = entry ? (entry.takes_part_as === "customer" ? short(entry.name) : null) : booking ? short(booking.name) : r.user_id !== null ? short(users.get(r.user_id)) : null;
    const kind: DoorEventKind = r.src === "r" ? "reversed" : r.action === "exit" ? "exit" : r.allowed ? "granted" : "denied";
    const reversal = r.entry_id !== null ? (reversals.get(r.entry_id) ?? null) : null;
    const admission = kind === "granted" && r.recorded && r.entry_id !== null;
    return {
      id: `${r.src}${r.id}`,
      kind,
      at: iso(r.at),
      door: r.court_id !== null ? (doors.get(r.court_id) ?? null) : null,
      keyName: r.key_id !== null ? (keys.get(r.key_id) ?? null) : null,
      reason: r.reason,
      recorded: r.recorded === true,
      person,
      bookingCode: booking?.code ?? null,
      entryId: r.entry_id,
      reversal: kind === "reversed" || admission ? reversal : null,
      reversible: admission && !reversal ? (open.get(r.entry_id!) ?? { why: "ENTRY_REVERSE_TOO_LATE" }) : null,
    };
  });
  const last = page[page.length - 1];
  return {
    events,
    next: more && last ? cursorOf(last.at_exact, last.src, last.id) : null,
    suspension: (await venueSuspension(venueId))?.kind ?? null,
    reversalMinutes: REVERSAL_WINDOW_MINUTES,
  };
}

/** Whether the venue has a door to show events of: a live entry key, or any door event in the log. */
export async function venueHasDoor(venueId: number): Promise<boolean> {
  const db = getDb();
  return !!(
    (await db.prepare("SELECT 1 FROM venue_api_keys WHERE venue_id = ? AND scope = 'entry' AND revoked_at IS NULL LIMIT 1").get(venueId)) ||
    (await db.prepare("SELECT 1 FROM entry_device_events WHERE venue_id = ? LIMIT 1").get(venueId))
  );
}
