import { getDb } from "./db";
import { admitEntry, entryDecision, entryResource, entryResources, selfPerson, type EntryDecision, type EntryPerson } from "./entries";
import { isEntryCode, userForEntryCode } from "./entry-codes";
import { shortAdultName } from "./short-name";
import { venueSuspension } from "./suspensions";
import {
  checkInWindow,
  deviceBookingRefusal,
  findBookingsByIds,
  getCourt,
  getVenue,
  recordDeviceArrival,
  type DeviceBookingDenial,
} from "./store";
import { addDays, slotStartsAt, todayISO } from "./time";
import type { Booking, Court, Refusal, Venue } from "./types";

/**
 * A venue's own door, turnstile or gate asking MySenam whether a person may enter now, and telling it who came and went
 * (ADR 0090; docs/integrations/external-api.md#for-devices). Called with a key made *For a door or turnstile* (scope `entry`,
 * lib/api-keys.ts), which reaches nothing else.
 *
 * **No second set of rules.** The answer is the one the customer letting themself in already gets: on a resource taking entries
 * with no set time, `entryDecision` (lib/entries.ts: the self check-in page's checks, the customer's own membership, pass or day
 * pass or travel visit, room, waiver, sign-off, and the induction when nobody is on the counter); on a booking, the door code's
 * checks where the door code would be the way in and the QR link's where the counter is (`deviceBookingRefusal`, lib/store.ts).
 * With `record`, an allowed entry is admitted through `admitEntry` itself (channel `device`), which asks everything again under
 * the resource's lock, and a booking's arrival is recorded as the customer's own (`check_ins.source = device`).
 *
 * **What a door is told.** Allowed or not, a reason code, until when, and, when allowed, the person's first name and initial
 * (`shortName`). Never a number, an email, a full name, or what a refusal was about beyond its code. Every answer is logged
 * (`entry_device_events`) with the key, the door, the account or booking id and the reason: nothing personal.
 *
 * **Who.** The account holder themself, by their personal entry code (lib/entry-codes.ts), or the customer of a booking by its
 * QR code (the booking's check-in token, which the confirmation already shows). A booking's six-character code is not taken:
 * it is printed on receipts and far easier to guess. A child, or a booking for somebody other than its customer, is the desk's.
 */

export interface EntryAnswer {
  allow: boolean;
  /** Why, as a code a device can act on (see `REASONS`). */
  reason: EntryReason;
  /** Until when the entry or booking counts (ISO 8601, UTC); with an allowed answer. */
  until?: string;
  /** The person's first name and initial, as the public sees a name; with an allowed answer. */
  name?: string;
  /** With `record`: whether this answer let somebody in on the record (false where they were in already). */
  recorded?: boolean;
}

/** Every reason a door may be given. The first six allow; the rest refuse. */
export const REASONS = [
  "membership",
  "pass",
  "day_pass",
  "travel",
  "booking",
  "already_in",
  "unknown_credential",
  "wrong_door",
  "nothing_admits",
  "full",
  "waiver_needed",
  "sign_off_needed",
  "induction_needed",
  "unpaid",
  "too_early",
  "over",
  "cancelled",
  "blocked",
  "flagged",
  "membership_lapsed",
  "not_member",
  "desk_only",
  "venue_closed",
  "suspended",
  "refused",
] as const;
export type EntryReason = (typeof REASONS)[number];

/** An exit's answer: a door never keeps anybody in, so it is always to let them out; `reason` says what was closed. */
export interface ExitAnswer {
  allow: true;
  reason: "checked_out" | "not_in" | "unknown_credential";
}

/** An entry refusal's code (lib/entries.ts) as a door's reason. */
function entryReason(r: Refusal): EntryReason {
  const code = r.code ?? "";
  if (code === "NBK_NO_MEMBERSHIP" || code === "NBK_PASS" || code === "NBK_NO_TRAVEL" || code === "NBK_TRAVEL_USED") return "nothing_admits";
  if (code === "NBK_FULL") return "full";
  if (code === "WAIVER_NEEDED") return "waiver_needed";
  if (code.startsWith("SIGN_OFF_NEEDED") || code.startsWith("CERTIFICATION_NEEDED")) return "sign_off_needed";
  if (code === "NBK_INDUCTION") return "induction_needed";
  if (code === "NBK_SELF_OFF" || code === "NBK_SELF_ONLY") return "desk_only";
  if (code === "PHONE_BLOCKED") return "blocked";
  if (code === "VENUE_NOT_OPEN") return "venue_closed";
  if (code === "VENUE_SECURITY_SUSPENDED") return "suspended";
  if (code.startsWith("R9_")) return "not_member";
  if (code === "NBK_NOT_ENTRY") return "wrong_door";
  return "refused";
}

/** A booking's refusal for a door (lib/store.ts `deviceBookingRefusal`) as a door's reason. */
function bookingReason(reason: DeviceBookingDenial): EntryReason {
  switch (reason) {
    case "no-induction":
      return "induction_needed";
    case "approval-needed":
      return "sign_off_needed";
    case "membership":
      return "membership_lapsed";
    case "too-early":
      return "too_early";
    case "unpaid":
    case "over":
    case "cancelled":
    case "blocked":
    case "flagged":
      return reason;
    default:
      // ask-desk, someone-else, supervised, not-unmanned, staffed-now: a person at the desk lets them in.
      return "desk_only";
  }
}

/** The booking's QR: its check-in token, or the `/checkin/<token>` address the QR encodes. */
function checkInTokenOf(raw: string): string | null {
  const m = /^(?:https?:\/\/[^\s]+\/checkin\/)?([a-f0-9]{32})$/.exec(raw);
  return m ? m[1] : null;
}

interface Asked {
  venueId: number;
  keyId: number;
  credential: unknown;
  door?: unknown;
  record?: unknown;
  /** The one door the key is bound to (migration 0460), from the key itself, never from the request; null or absent for a venue-wide key. */
  boundDoor?: number | null;
}

interface Event {
  action: "check" | "exit";
  courtId: number | null;
  userId: number | null;
  bookingId: number | null;
  entryId: number | null;
  allowed: boolean;
  reason: string;
  recorded: boolean;
}

/** Every answer, with nothing personal beyond the account's or booking's id. */
async function logEvent(venueId: number, keyId: number, e: Event): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO entry_device_events (venue_id, key_id, court_id, user_id, booking_id, entry_id, action, allowed, reason, recorded)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(venueId, keyId, e.courtId, e.userId, e.bookingId, e.entryId, e.action, e.allowed, e.reason, e.recorded);
}

/** The door asked for: one of the venue's courts, `null` where none was given, `false` where it is not the venue's. */
async function doorOf(venueId: number, raw: unknown): Promise<Court | null | false> {
  if (raw === undefined || raw === null) return null;
  const id = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(id) || id <= 0) return false;
  const court = await getCourt(id);
  return court && court.venueId === venueId ? court : false;
}

/**
 * The door a request is answered for. A key bound to a door answers for that door only: a request naming no door is
 * that door's, and one naming any other is not this key's door (`false`), so a key copied from one reader lets nobody in,
 * or out on the record, anywhere else.
 */
async function doorAsked(input: Pick<Asked, "venueId" | "door" | "boundDoor">): Promise<Court | null | false> {
  const door = await doorOf(input.venueId, input.door);
  if (!input.boundDoor) return door;
  if (door === null) return doorOf(input.venueId, input.boundDoor);
  return door && door.id === input.boundDoor ? door : false;
}

/** The moment a booking ends, as ISO 8601. */
const endsAt = (b: Booking, zone: string) => slotStartsAt(b.date, b.endHour, zone).toISOString();

/** The account's bookings at this venue (on this door, where one is given) whose check-in window is open now. */
async function bookingsNow(venue: Venue, userId: number, door: Court | null): Promise<Booking[]> {
  const today = todayISO(venue.timeZone);
  const rows = (await getDb()
    .prepare(
      `SELECT b.id FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id = ? AND b.user_id = ? AND b.status = 'confirmed' AND b.date BETWEEN ? AND ? ${door ? "AND b.court_id = ?" : ""}
        ORDER BY b.date, b.start_min, b.id`
    )
    .all(venue.id, userId, addDays(today, -1), today, ...(door ? [door.id] : []))) as { id: number }[];
  if (rows.length === 0) return [];
  return (await findBookingsByIds(rows.map((r) => r.id))).filter((b) => checkInWindow(b, venue.timeZone) === null);
}

type Outcome = { answer: EntryAnswer; event: Omit<Event, "action"> };

/** A booking at the door: allowed or not by `deviceBookingRefusal`, its arrival recorded on asking. */
async function bookingOutcome(booking: Booking, court: Court, venue: Venue, record: boolean, userId: number | null): Promise<Outcome> {
  const base = { courtId: court.id, userId, bookingId: booking.id, entryId: null };
  const refused = await deviceBookingRefusal(booking, court, venue);
  if (refused) return { answer: { allow: false, reason: bookingReason(refused.reason) }, event: { ...base, allowed: false, reason: bookingReason(refused.reason), recorded: false } };
  let recorded = false;
  if (record) {
    const already = !!booking.checkedInAt;
    if (!(await recordDeviceArrival(booking.id))) return { answer: { allow: false, reason: "cancelled" }, event: { ...base, allowed: false, reason: "cancelled", recorded: false } };
    recorded = !already;
  }
  const reason: EntryReason = booking.checkedInAt ? "already_in" : "booking";
  return {
    answer: { allow: true, reason, until: endsAt(booking, venue.timeZone), name: shortAdultName(booking.name), ...(record ? { recorded } : {}) },
    event: { ...base, allowed: true, reason, recorded },
  };
}

/** An entry with no set time at the door: `entryDecision`, admitted through `admitEntry` on asking. */
async function entryOutcome(decision: EntryDecision, person: EntryPerson, record: boolean, userId: number): Promise<Outcome> {
  if (!decision.ok) {
    const reason = entryReason(decision);
    return { answer: { allow: false, reason }, event: { courtId: null, userId, bookingId: null, entryId: null, allowed: false, reason, recorded: false } };
  }
  const base = { courtId: decision.courtId, userId, bookingId: null };
  if (decision.alreadyIn || !record) {
    // A door never sells: `any` finds a membership, a pass or a travel visit, never a walk-in.
    const reason: EntryReason = decision.alreadyIn || decision.admittedBy === null || decision.admittedBy === "walk_in" ? "already_in" : decision.admittedBy;
    return {
      answer: { allow: true, reason, until: decision.stayUntil, name: shortAdultName(decision.name), ...(record ? { recorded: false } : {}) },
      event: { ...base, entryId: null, allowed: true, reason, recorded: false },
    };
  }
  const admitted = await admitEntry({ courtId: decision.courtId, person, by: { kind: "any" }, channel: "device", staff: null });
  if (!admitted.ok) {
    // Somebody let in a moment ago on another door, or the last place taken meanwhile: the lock's answer stands.
    if (admitted.code === "NBK_ALREADY_IN")
      return { answer: { allow: true, reason: "already_in", until: decision.stayUntil, name: shortAdultName(decision.name), recorded: false }, event: { ...base, entryId: null, allowed: true, reason: "already_in", recorded: false } };
    const reason = entryReason(admitted);
    return { answer: { allow: false, reason }, event: { ...base, entryId: null, allowed: false, reason, recorded: false } };
  }
  const reason: EntryReason = admitted.admittedBy === "walk_in" ? "refused" : admitted.admittedBy;
  return {
    answer: { allow: true, reason, until: admitted.stayUntil, name: shortAdultName(admitted.name), recorded: true },
    event: { ...base, entryId: admitted.id, allowed: true, reason, recorded: true },
  };
}

/** The account at a door: a booking whose window is open, else an entry with no set time; a refusal from whichever it had. */
async function accountOutcome(venue: Venue, userId: number, door: Court | null, record: boolean): Promise<Outcome> {
  const person = await selfPerson(userId);
  const none = { courtId: door?.id ?? null, userId, bookingId: null, entryId: null };
  if (!person) return { answer: { allow: false, reason: "unknown_credential" }, event: { ...none, allowed: false, reason: "unknown_credential", recorded: false } };
  let refused: Outcome | null = null;
  for (const booking of await bookingsNow(venue, userId, door)) {
    const court = door ?? (await getCourt(booking.courtId))!;
    const out = await bookingOutcome(booking, court, venue, record, userId);
    if (out.answer.allow) return out;
    refused ??= out;
  }
  const resources = door ? [await entryResource(door.id)].filter((r) => r !== null) : await entryResources(venue.id);
  for (const r of resources) {
    const decision = await entryDecision({ courtId: r.courtId, person, by: { kind: "any" }, channel: "device" });
    const out = await entryOutcome(decision, person, record, userId);
    if (out.answer.allow) return out;
    if (out.event.courtId === null) out.event.courtId = r.courtId;
    refused ??= out;
  }
  return refused ?? { answer: { allow: false, reason: "nothing_admits" }, event: { ...none, allowed: false, reason: "nothing_admits", recorded: false } };
}

/**
 * `POST /api/v1/entry/check`: may this credential's person come in now, at this venue (and this door, where given)? With
 * `record: true` and an allowed answer, they are let in on the record. One indexed lookup finds the credential (an entry code
 * by its hash, a booking by its check-in token); the rest is the rules' own queries, the same however many members the venue
 * has.
 */
export async function entryCheck(input: Asked): Promise<EntryAnswer> {
  const record = input.record === true;
  const raw = typeof input.credential === "string" ? input.credential.trim() : "";
  const refuseWith = async (reason: EntryReason, e: Partial<Event> = {}): Promise<EntryAnswer> => {
    await logEvent(input.venueId, input.keyId, { action: "check", courtId: null, userId: null, bookingId: null, entryId: null, allowed: false, reason, recorded: false, ...e });
    return { allow: false, reason };
  };
  const door = await doorAsked(input);
  if (door === false) return refuseWith("wrong_door");
  const venue = await getVenue(input.venueId);
  if (!venue) return refuseWith("venue_closed");
  // Suspended for security (ADR 0105): nobody is let in by a door, on a booking or anything else, whatever they hold. A
  // commercial or administrative suspension is not asked here: what the person already holds still lets them in, by the rules.
  if ((await venueSuspension(input.venueId))?.kind === "security") return refuseWith("suspended", { courtId: door?.id ?? null });

  let out: Outcome;
  if (isEntryCode(raw)) {
    const userId = await userForEntryCode(raw);
    if (userId === null) return refuseWith("unknown_credential", { courtId: door?.id ?? null });
    out = await accountOutcome(venue, userId, door, record);
  } else {
    const token = checkInTokenOf(raw);
    const row = token ? ((await getDb().prepare("SELECT id FROM bookings WHERE check_in_token = ?").get(token)) as { id: number } | undefined) : undefined;
    const booking = row ? (await findBookingsByIds([row.id]))[0] : undefined;
    if (!booking) return refuseWith("unknown_credential", { courtId: door?.id ?? null });
    const court = (await getCourt(booking.courtId))!;
    // Another venue's booking is not this door's, and says nothing more.
    if (court.venueId !== input.venueId) return refuseWith("unknown_credential", { courtId: door?.id ?? null });
    if (door && door.id !== court.id) return refuseWith("wrong_door", { courtId: door.id, bookingId: booking.id });
    out = await bookingOutcome(booking, court, venue, record, null);
  }
  await logEvent(input.venueId, input.keyId, { action: "check", ...out.event });
  return out.answer;
}

/**
 * `POST /api/v1/entry/exit`: the person went out. Their open entries at the venue (on this door, where given) close as left by
 * the door (`out_reason = device_exit`), and a booking's arrival today is marked out, so occupancy is right without waiting for
 * the longest stay. Always an answer to let them out.
 */
export async function entryExit(input: Omit<Asked, "record">): Promise<ExitAnswer> {
  const raw = typeof input.credential === "string" ? input.credential.trim() : "";
  const door = await doorAsked(input);
  // A door that is not the venue's (or not the bound key's) closes nothing, and never falls back to the whole venue.
  // The person is let out all the same: only the record is left alone.
  if (door === false) {
    await logEvent(input.venueId, input.keyId, { action: "exit", courtId: null, userId: null, bookingId: null, entryId: null, allowed: true, reason: "not_in", recorded: false });
    return { allow: true, reason: "not_in" };
  }
  const courtId = door ? door.id : null;
  const db = getDb();
  const now = new Date().toISOString();
  let userId: number | null = null;
  let bookingIds: number[] = [];
  let closedEntry: number | null = null;
  if (isEntryCode(raw)) {
    userId = await userForEntryCode(raw);
    const person = userId !== null ? await selfPerson(userId) : null;
    if (person && userId !== null) {
      const closed = (await db
        .prepare(
          `UPDATE entries e SET checked_out_at = ?::timestamptz, out_reason = 'device_exit'
            WHERE e.venue_id = ? ${courtId ? "AND e.court_id = ?" : ""} AND e.takes_part_as = 'customer' AND phone_key(e.phone) = phone_key(?)
              AND e.checked_out_at IS NULL AND e.admitted_at <= ?::timestamptz AND e.stay_until > ?::timestamptz
            RETURNING e.id`
        )
        .all(now, input.venueId, ...(courtId ? [courtId] : []), person.phone, now, now)) as { id: number }[];
      closedEntry = closed[0]?.id ?? null;
      const venue = await getVenue(input.venueId);
      if (venue) bookingIds = (await bookingsNow(venue, userId, door || null)).map((b) => b.id);
    }
  } else {
    const token = checkInTokenOf(raw);
    const row = token
      ? ((await db.prepare(`SELECT b.id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.check_in_token = ? AND c.venue_id = ? ${courtId ? "AND c.id = ?" : ""}`).get(token, input.venueId, ...(courtId ? [courtId] : []))) as
          | { id: number }
          | undefined)
      : undefined;
    if (row) bookingIds = [row.id];
  }
  let bookingsOut = 0;
  for (const id of bookingIds)
    bookingsOut += (await db.prepare("UPDATE check_ins SET checked_out_at = datetime('now') WHERE booking_id = ? AND checked_out_at IS NULL").run(id)).changes;
  const known = userId !== null || bookingIds.length > 0;
  const reason: ExitAnswer["reason"] = !known ? "unknown_credential" : closedEntry !== null || bookingsOut > 0 ? "checked_out" : "not_in";
  await logEvent(input.venueId, input.keyId, {
    action: "exit",
    courtId,
    userId,
    bookingId: bookingIds[0] ?? null,
    entryId: closedEntry,
    allowed: true,
    reason,
    recorded: reason === "checked_out",
  });
  return { allow: true, reason };
}
