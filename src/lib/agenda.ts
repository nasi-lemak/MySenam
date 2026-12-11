// Client-safe and pure: no database, no request. The reads are in lib/agenda-reads.ts.
import { stillToCome } from "./booking-order";
import { slotStartsAt } from "./time";
import type { UserBookingRow } from "./store";

/**
 * A person's agenda (docs/features/booking.md#your-agenda; PLY-13 of the product redesign audit): in one list, in time
 * order, what the signed-in account and the people it books for have coming that has a time: court bookings, class
 * places and lessons, open games they host or have a place in, and competition matches with a day and a time. Each
 * says what it is, when, where and for whom, and links to its own page.
 *
 * Where two items for the same person overlap in time, both are marked with what they clash with. A clash is only
 * said, never acted on: nothing is refused, moved or cancelled because of one. Two items clash when one starts before
 * the other ends, so one ending at 7:00 and the next starting at 7:00 do not; two items on the same booking (a court
 * and the game on it, or a ladder challenge played on it) are the same court time and never clash.
 *
 * Who an item is for is the account itself (`ME`) or a participant it acts for (`p<id>`), named to this account only;
 * the reads decide whose items come in (a child's only to a live guardian: lib/agenda-reads.ts). This file only orders
 * them and finds the clashes, so it is tested directly (tests/agenda.test.ts).
 */

export type AgendaKind = "court" | "class" | "lesson" | "game" | "match" | "challenge" | "fixture";

/** Somebody an item is for: the account itself (`key` "me", no name) or a participant it acts for, by name. */
export interface AgendaPerson {
  key: string;
  name: string | null;
}

export const ME: AgendaPerson = { key: "me", name: null };
export const participantPerson = (id: number, name: string | null): AgendaPerson => ({ key: `p${id}`, name });

/** One thing on the agenda, as the reads give it. Times are the venue's wall clock (`zone`). */
export interface AgendaEntry {
  /** Unique: "booking-12", "game-3", "tournament-40", "ladder-9", "team_league-5". */
  key: string;
  kind: AgendaKind;
  /** The competition, for a match, challenge or fixture. */
  event: string | null;
  /** A class place: the class. */
  classTitle: string | null;
  /** A lesson: its coach. */
  coachName: string | null;
  /** The court, room or lane, as a customer may be told it; null where it is not known or not yet given. */
  court: string | null;
  venueName: string;
  sport: string | null;
  date: string;
  startMin: number;
  endMin: number;
  zone: string;
  people: AgendaPerson[];
  /** Its own page. */
  link: string;
  /** The booking it takes place on, where known: items on the same booking never clash with each other. */
  bookingId: number | null;
  /** An open game: the account hosts it (`game`), or a court booking of the account's carries an open game it hosts. */
  hosting: boolean;
}

/** What an item clashes with, and for whom of its people. */
export interface AgendaClash {
  key: string;
  people: AgendaPerson[];
}

export interface AgendaItem extends AgendaEntry {
  /** When it starts and ends, as instants (milliseconds). */
  startsAt: number;
  endsAt: number;
  clashes: AgendaClash[];
}

/** The instant a venue's wall-clock minute of a day is. */
const at = (date: string, minute: number, zone: string) => slotStartsAt(date, minute / 60, zone).getTime();

/**
 * The agenda: the entries still to come or under way at `now` (one that has ended is gone), each once (an item given
 * twice keeps everybody either gave), soonest first, and each marked with the items it clashes with for the same
 * person.
 */
export function buildAgenda(entries: AgendaEntry[], now: number = Date.now()): AgendaItem[] {
  const byKey = new Map<string, AgendaItem>();
  for (const e of entries) {
    const startsAt = at(e.date, e.startMin, e.zone);
    const endsAt = at(e.date, Math.max(e.endMin, e.startMin), e.zone);
    if (endsAt <= now) continue;
    const had = byKey.get(e.key);
    if (had) {
      for (const p of e.people) if (!had.people.some((q) => q.key === p.key)) had.people.push(p);
      had.hosting = had.hosting || e.hosting;
      continue;
    }
    byKey.set(e.key, { ...e, people: [...e.people], startsAt, endsAt, clashes: [] });
  }
  const items = [...byKey.values()].sort((a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt || a.key.localeCompare(b.key));
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    // Sorted by start: only those starting before this one ends can overlap it.
    for (let j = i + 1; j < items.length && items[j].startsAt < a.endsAt; j++) {
      const b = items[j];
      if (a.bookingId !== null && a.bookingId === b.bookingId) continue;
      const shared = a.people.filter((p) => b.people.some((q) => q.key === p.key));
      if (shared.length === 0) continue;
      a.clashes.push({ key: b.key, people: shared });
      b.clashes.push({ key: a.key, people: shared });
    }
  }
  return items;
}

/** A booking of the account's as the agenda lists it. */
type AgendaBooking = Pick<
  UserBookingRow,
  "id" | "status" | "date" | "startMin" | "endMin" | "endHour" | "venueTimeZone" | "venueName" | "courtName" | "sport" | "classId" | "coachId" | "classTitle" | "coachName" | "openGameId"
>;

/**
 * The account's own bookings still to come as agenda entries: each for the people who take part in it (`takingPart`,
 * by booking; with nobody recorded, the account itself, as a booking always was), linked to its card on the account
 * page, and saying it carries the open game the account hosts on it.
 */
export function bookingEntries(bookings: AgendaBooking[], takingPart: Map<number, AgendaPerson[]>): AgendaEntry[] {
  return bookings.filter(stillToCome).map((b) => ({
    key: `booking-${b.id}`,
    kind: b.classId ? "class" : b.coachId ? "lesson" : "court",
    event: null,
    classTitle: b.classTitle ?? null,
    coachName: b.coachName ?? null,
    court: b.courtName,
    venueName: b.venueName,
    sport: b.sport,
    date: b.date,
    startMin: b.startMin,
    endMin: b.endMin,
    zone: b.venueTimeZone,
    people: takingPart.get(b.id) ?? [ME],
    link: `/account#booking-${b.id}`,
    bookingId: b.id,
    hosting: (b.openGameId ?? null) !== null,
  }));
}
