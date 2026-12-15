import { getDb, isUniqueViolation, withTransaction } from "./db";
import { refuse } from "./entitlements";
import type { ErrorCode } from "./i18n";
import { courtZone } from "./store";
import { localDateOf } from "./time";
import { lockTravelVisits } from "./travel-visits";
import type { Refusal } from "./types";

/**
 * Reversing a door's admission (ADR 0105; docs/features/venue-operations.md#reversing-a-doors-admission; migration 0461).
 *
 * A door asking with `record` lets the person in on the record before they go through (ADR 0090). Where the door then did not
 * open, the person turned back, or the answer was lost on the way, the venue's staff, desk or manager, may reverse that
 * admission: the entry stays, closed as `reversed`, so it no longer counts in the room, as a travel visit's day or among the
 * day's entries, and exactly what it spent is given back, once:
 *
 * - a pass's entry: the ledger line it spent (`pass_entries` naming the entry) is answered by one giving it back;
 * - a day pass's day: that entry given back, and the day freed (`day_used_on` cleared), where this admission was the one that
 *   used it; a later entry the same day on a day already used spent nothing, so gives nothing back;
 * - a travel visit: the day is no longer counted, where no other travel entry by the number counts that day;
 * - a membership: nothing was spent; the entry stops counting.
 *
 * **Bounded.** Only an admission a door recorded (`channel = device`), within `REVERSAL_WINDOW_MINUTES` of it, and only while
 * nothing says the person was inside: refused once the person was recorded leaving by a door (an exit is evidence they were in),
 * let through again by a door, or let in again anywhere at the venue after it. Nothing reports a passage that did happen, so
 * staff are told the door cannot say whether the person went through: a reversal is their judgement, logged, and never proof
 * that anybody left. A lost answer is not proof nobody entered either; emergency exits are the venue's hardware's and untouched.
 *
 * **Once, and safe to ask again.** Under the entry's row lock (and the pass's, or the number's travel visits), in one
 * transaction: the second of two members of staff reversing at once, or one pressing twice, is answered with the first's
 * reversal and gives nothing back again (`entry_reversals.entry_id` is unique as a last guard).
 */

/** How long after a door's admission staff may reverse it: long enough for the person to come to the desk, short enough that the entry is not a visit somebody had. */
export const REVERSAL_WINDOW_MINUTES = 15;

/** Why staff reverse it, from a fixed list (the note says anything more). */
export const REVERSAL_REASONS = ["door_did_not_open", "turned_back", "answer_lost", "scanned_by_mistake", "other"] as const;
export type ReversalReason = (typeof REVERSAL_REASONS)[number];

/** What the reversal gave back. */
export type Restored = "pass_entry" | "day_pass_day" | "travel_visit" | "nothing";

export const MAX_REVERSAL_NOTE = 200;

export interface Reversal {
  id: number;
  entryId: number;
  at: string;
  by: string;
  reason: ReversalReason;
  note: string | null;
  restored: Restored;
  /** The pass given back to, by its code, and what is left on it now. */
  pass?: { code: string; remaining: number } | null;
}

export type ReverseResult = ({ ok: true; already: boolean } & Reversal) | Refusal;

interface EntryRow {
  id: number;
  venue_id: number;
  court_id: number;
  takes_part_as: string;
  user_id: number | null;
  name: string;
  phone: string;
  admitted_by: string;
  pass_id: number | null;
  channel: string;
  admitted_at: unknown;
  checked_out_at: unknown;
  out_reason: string | null;
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/**
 * Why this entry may not be reversed at `now`, or null where it may. Asked for the door events list without a lock and again,
 * under the entry's lock, by `reverseEntry`.
 */
async function blocked(e: EntryRow, now: Date): Promise<ErrorCode | null> {
  if (e.channel !== "device") return "ENTRY_REVERSE_NOT_DOOR";
  if (e.out_reason === "device_exit") return "ENTRY_REVERSE_EXITED";
  const admitted = iso(e.admitted_at);
  if (now.getTime() - Date.parse(admitted) > REVERSAL_WINDOW_MINUTES * 60_000) return "ENTRY_REVERSE_TOO_LATE";
  const db = getDb();
  if (e.user_id !== null) {
    // A door saw them after it: out through an exit (they were in), or through again (the entry was used).
    const seen = (await db
      .prepare(
        `SELECT d.action FROM entry_device_events d
          WHERE d.venue_id = ? AND d.user_id = ? AND d.at > ?::timestamptz AND d.entry_id IS DISTINCT FROM ?
            AND (d.action = 'exit' OR d.allowed) ORDER BY d.action = 'exit' DESC LIMIT 1`
      )
      .get(e.venue_id, e.user_id, admitted, e.id)) as { action: string } | undefined;
    if (seen) return seen.action === "exit" ? "ENTRY_REVERSE_EXITED" : "ENTRY_REVERSE_USED_AFTER";
  }
  // Let in again anywhere at the venue after it, by any channel.
  const later = await db
    .prepare(
      `SELECT 1 FROM entries e2 WHERE e2.venue_id = ? AND e2.id <> ? AND e2.admitted_at > ?::timestamptz
         AND e2.takes_part_as = 'customer' AND phone_key(e2.phone) = phone_key(?) AND e2.out_reason IS DISTINCT FROM 'reversed' LIMIT 1`
    )
    .get(e.venue_id, e.id, admitted, e.phone);
  if (later) return "ENTRY_REVERSE_USED_AFTER";
  return null;
}

const ENTRY_COLUMNS = "id, venue_id, court_id, takes_part_as, user_id, name, phone, admitted_by, pass_id, channel, admitted_at, checked_out_at, out_reason";

/** Whether each of these entries may be reversed now: until when, or why not. For the door events list (no lock). */
export async function reversibility(venueId: number, entryIds: number[], now: Date = new Date()): Promise<Map<number, { until: string } | { why: ErrorCode }>> {
  const out = new Map<number, { until: string } | { why: ErrorCode }>();
  if (entryIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM entries WHERE venue_id = ? AND id IN (${entryIds.map(() => "?").join(",")})`)
    .all(venueId, ...entryIds)) as EntryRow[];
  const reversed = new Set(
    ((await getDb().prepare(`SELECT entry_id FROM entry_reversals WHERE entry_id IN (${entryIds.map(() => "?").join(",")})`).all(...entryIds)) as { entry_id: number }[]).map(
      (r) => r.entry_id
    )
  );
  for (const r of rows) {
    if (reversed.has(r.id)) continue;
    const why = await blocked(r, now);
    out.set(r.id, why ? { why } : { until: new Date(Date.parse(iso(r.admitted_at)) + REVERSAL_WINDOW_MINUTES * 60_000).toISOString() });
  }
  return out;
}

interface ReversalRow {
  id: number;
  entry_id: number;
  at: unknown;
  admin_name: string;
  reason: ReversalReason;
  note: string | null;
  restored: Restored;
}

const toReversal = (r: ReversalRow): Reversal => ({ id: r.id, entryId: r.entry_id, at: iso(r.at), by: r.admin_name, reason: r.reason, note: r.note, restored: r.restored });

/** The reversals of these entries, by entry. */
export async function reversalsOf(entryIds: number[]): Promise<Map<number, Reversal>> {
  if (entryIds.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT id, entry_id, at, admin_name, reason, note, restored FROM entry_reversals WHERE entry_id IN (${entryIds.map(() => "?").join(",")})`)
    .all(...entryIds)) as ReversalRow[];
  return new Map(rows.map((r) => [r.entry_id, toReversal(r)]));
}

/**
 * Reverse a door's admission: give back exactly what it spent and stop it counting, once, under the entry's lock. Asked again
 * (or by two people at once), it answers the reversal already made (`already: true`) and gives nothing back again.
 */
export async function reverseEntry(
  venueId: number,
  entryId: number,
  input: { reason: unknown; note?: unknown },
  staff: { id: number | null; name: string },
  now: () => Date = () => new Date()
): Promise<ReverseResult> {
  if (typeof input.reason !== "string" || !(REVERSAL_REASONS as readonly string[]).includes(input.reason)) return refuse("ENTRY_REVERSE_REASON");
  const reason = input.reason as ReversalReason;
  const note = typeof input.note === "string" && input.note.trim() !== "" ? input.note.trim().replace(/\s+/g, " ").slice(0, MAX_REVERSAL_NOTE) : null;
  if (reason === "other" && note === null) return refuse("ENTRY_REVERSE_NOTE");
  try {
    return await withTransaction(async (): Promise<ReverseResult> => {
      const db = getDb();
      // The entry's row first: a second reversal waits here, then finds the first.
      const e = (await db.prepare(`SELECT ${ENTRY_COLUMNS} FROM entries WHERE id = ? AND venue_id = ? FOR UPDATE`).get(entryId, venueId)) as EntryRow | undefined;
      if (!e) return refuse("ENTRY_REVERSE_NOT_FOUND");
      const done = (await db.prepare("SELECT id, entry_id, at, admin_name, reason, note, restored FROM entry_reversals WHERE entry_id = ?").get(entryId)) as ReversalRow | undefined;
      if (done) return { ok: true, already: true, ...toReversal(done) };
      const why = await blocked(e, now());
      if (why) return refuse(why);

      let restored: Restored = "nothing";
      let pass: { code: string; remaining: number } | null = null;
      const zone = await courtZone(e.court_id);
      const day = localDateOf(iso(e.admitted_at), zone);
      if (e.pass_id !== null) {
        const p = (await db.prepare("SELECT id, code, day_pass, day_used_on::text AS day_used_on FROM passes WHERE id = ? FOR UPDATE").get(e.pass_id)) as
          | { id: number; code: string; day_pass: boolean; day_used_on: string | null }
          | undefined;
        const spent = (await db.prepare("SELECT COALESCE(SUM(delta), 0)::int AS n FROM pass_entries WHERE pass_id = ? AND entry_id = ?").get(e.pass_id, e.id)) as { n: number };
        // Only what this entry spent and has not had back: a day pass's later entry the same day spent nothing.
        if (p && Number(spent.n) < 0) {
          await db.prepare("INSERT INTO pass_entries (pass_id, delta, reason, entry_id) VALUES (?, 1, ?, ?)").run(p.id, "Entry reversed: the person could not go through", e.id);
          restored = "pass_entry";
          if (p.day_pass && p.day_used_on === day) {
            await db.prepare("UPDATE passes SET day_used_on = NULL WHERE id = ?").run(p.id);
            restored = "day_pass_day";
          }
        }
        if (p) {
          const left = (await db
            .prepare("SELECT (p.entries + COALESCE((SELECT SUM(delta) FROM pass_entries pe WHERE pe.pass_id = p.id), 0))::int AS n FROM passes p WHERE p.id = ?")
            .get(p.id)) as { n: number };
          pass = { code: p.code, remaining: Number(left.n) };
        }
      } else if (e.admitted_by === "travel") {
        await lockTravelVisits({ venueId: e.venue_id }, e.phone);
        // Another travel entry by the number that day at the host's business still counts the day: then this one spent nothing.
        const other = await db
          .prepare(
            `SELECT 1 FROM entries e2
              WHERE e2.venue_id IN (SELECT b.id FROM venues b JOIN venues h ON COALESCE(b.business_id, -b.id) = COALESCE(h.business_id, -h.id) WHERE h.id = ?)
                AND e2.id <> ? AND e2.admitted_by = 'travel' AND e2.takes_part_as = 'customer' AND phone_key(e2.phone) = phone_key(?)
                AND (e2.admitted_at AT TIME ZONE ?)::date = ?::date AND e2.out_reason IS DISTINCT FROM 'reversed' LIMIT 1`
          )
          .get(e.venue_id, e.id, e.phone, zone, day);
        if (!other) restored = "travel_visit";
      }
      const at = now().toISOString();
      await db
        .prepare("UPDATE entries SET checked_out_at = COALESCE(checked_out_at, ?::timestamptz), out_reason = 'reversed' WHERE id = ?")
        .run(at, e.id);
      const row = (await db
        .prepare(
          `INSERT INTO entry_reversals (entry_id, venue_id, admin_id, admin_name, reason, note, restored, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?::timestamptz) RETURNING id, entry_id, at, admin_name, reason, note, restored`
        )
        .get(e.id, venueId, staff.id, staff.name.slice(0, 120), reason, note, restored, at)) as ReversalRow;
      return { ok: true, already: false, ...toReversal(row), pass };
    });
  } catch (err) {
    // The unique entry_id held where two committed at once: the one that did is the answer.
    if (!isUniqueViolation(err, "entry_reversals")) throw err;
    const done = (await getDb().prepare("SELECT id, entry_id, at, admin_name, reason, note, restored FROM entry_reversals WHERE entry_id = ?").get(entryId)) as ReversalRow | undefined;
    if (!done) throw err;
    return { ok: true, already: true, ...toReversal(done) };
  }
}
