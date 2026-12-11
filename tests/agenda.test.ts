import { describe, expect, it } from "vitest";
import { bookingEntries, buildAgenda, ME, participantPerson, type AgendaEntry } from "../src/lib/agenda";
import { addDays, slotStartsAt } from "../src/lib/time";

/**
 * The agenda (lib/agenda.ts; docs/features/booking.md#your-agenda; PLY-13): one list in time order of what an account
 * and the people it books for have coming, each once, with clashes for the same person marked on both items and never
 * acted on. Pure: built here from entries as the reads give them (the reads are tests/agenda-reads.test.ts).
 */

const KL = "Asia/Kuala_Lumpur";
const day = "2030-03-04";
const arjun = participantPerson(12, "Arjun");
const mira = participantPerson(13, "Mira");
const now = slotStartsAt(day, 8, KL).getTime();

function entry(key: string, startMin: number, endMin: number, over: Partial<AgendaEntry> = {}): AgendaEntry {
  return {
    key,
    kind: "court",
    event: null,
    classTitle: null,
    coachName: null,
    court: "Court 1",
    venueName: "Arena",
    sport: "badminton",
    date: day,
    startMin,
    endMin,
    zone: KL,
    people: [ME],
    link: `/account#${key}`,
    bookingId: null,
    hosting: false,
    ...over,
  };
}

describe("the agenda's order", () => {
  it("is soonest first across days and kinds, then the shorter, then by key", () => {
    const items = buildAgenda(
      [
        entry("booking-3", 19 * 60, 20 * 60, { date: addDays(day, 1) }),
        entry("game-1", 18 * 60, 20 * 60, { kind: "game" }),
        entry("tournament-9", 18 * 60, 19 * 60, { kind: "match", event: "Club Open" }),
        entry("booking-1", 9 * 60, 10 * 60),
      ],
      now
    );
    expect(items.map((i) => i.key)).toEqual(["booking-1", "tournament-9", "game-1", "booking-3"]);
    expect(items[0].startsAt).toBe(slotStartsAt(day, 9, KL).getTime());
    expect(items[0].endsAt).toBe(slotStartsAt(day, 10, KL).getTime());
  });

  it("orders by the instant, so a venue in another time zone sits where its time falls", () => {
    // 9:00 in Kuala Lumpur is 1:00 UTC; 8:30 in Bangkok (an hour behind) is 9:30 in Kuala Lumpur.
    const items = buildAgenda([entry("bangkok", 8 * 60 + 30, 9 * 60 + 30, { zone: "Asia/Bangkok" }), entry("kl", 9 * 60, 10 * 60)], now);
    expect(items.map((i) => i.key)).toEqual(["kl", "bangkok"]);
    expect(items[0].clashes.map((c) => c.key)).toEqual(["bangkok"]);
  });

  it("keeps what is under way and drops what has ended", () => {
    const later = slotStartsAt(day, 9.5, KL).getTime();
    const items = buildAgenda([entry("done", 8 * 60, 9 * 60), entry("going", 9 * 60, 10 * 60), entry("next", 11 * 60, 12 * 60)], later);
    expect(items.map((i) => i.key)).toEqual(["going", "next"]);
  });

  it("lists an item given twice once, for everybody either gave", () => {
    const items = buildAgenda([entry("booking-5", 600, 660, { people: [arjun] }), entry("booking-5", 600, 660, { people: [mira, arjun] })], now);
    expect(items).toHaveLength(1);
    expect(items[0].people).toEqual([arjun, mira]);
  });
});

describe("clashes", () => {
  it("marks both of two items that overlap for the same person, with what each clashes with", () => {
    const items = buildAgenda([entry("booking-1", 18 * 60, 19 * 60), entry("game-2", 18 * 60 + 30, 19 * 60 + 30, { kind: "game", bookingId: 99 })], now);
    expect(items[0].clashes).toEqual([{ key: "game-2", people: [ME] }]);
    expect(items[1].clashes).toEqual([{ key: "booking-1", people: [ME] }]);
  });

  it("does not clash where one ends as the next starts", () => {
    const items = buildAgenda([entry("a", 18 * 60, 19 * 60), entry("b", 19 * 60, 20 * 60), entry("c", 20 * 60, 21 * 60)], now);
    expect(items.every((i) => i.clashes.length === 0)).toBe(true);
  });

  it("does not clash for different people at the same time: a parent's court and a child's class", () => {
    const items = buildAgenda([entry("booking-1", 17 * 60, 18 * 60), entry("booking-2", 17 * 60, 18 * 60, { kind: "class", classTitle: "Junior swim", people: [arjun] })], now);
    expect(items.every((i) => i.clashes.length === 0)).toBe(true);
  });

  it("clashes for a child on two things at once, saying for whom when the item has others on it", () => {
    const items = buildAgenda(
      [
        entry("booking-1", 17 * 60, 18 * 60, { people: [arjun, mira] }),
        entry("tournament-4", 17 * 60 + 15, 17 * 60 + 45, { kind: "match", event: "Junior Cup", people: [arjun] }),
      ],
      now
    );
    expect(items.find((i) => i.key === "booking-1")!.clashes).toEqual([{ key: "tournament-4", people: [arjun] }]);
    expect(items.find((i) => i.key === "tournament-4")!.clashes).toEqual([{ key: "booking-1", people: [arjun] }]);
  });

  it("never clashes two items on the same booking: the court and the game on it, a challenge played on it", () => {
    const items = buildAgenda(
      [entry("booking-7", 18 * 60, 19 * 60, { bookingId: 7 }), entry("ladder-3", 18 * 60, 19 * 60, { kind: "challenge", event: "Club Ladder", bookingId: 7 })],
      now
    );
    expect(items.every((i) => i.clashes.length === 0)).toBe(true);
  });

  it("finds every clash of a long item, not only with the next one", () => {
    const items = buildAgenda([entry("long", 9 * 60, 13 * 60), entry("x", 10 * 60, 11 * 60), entry("y", 12 * 60, 12 * 60 + 30), entry("z", 13 * 60, 14 * 60)], now);
    expect(items.find((i) => i.key === "long")!.clashes.map((c) => c.key)).toEqual(["x", "y"]);
    expect(items.find((i) => i.key === "z")!.clashes).toEqual([]);
  });

  it("works past midnight: a session to 1:00 clashes with one at 0:30 the next day", () => {
    const items = buildAgenda([entry("late", 23 * 60, 25 * 60), entry("early", 30, 90, { date: addDays(day, 1) })], now);
    expect(items[0].clashes.map((c) => c.key)).toEqual(["early"]);
  });
});

describe("the account's own bookings", () => {
  const booking = (over: Record<string, unknown> = {}) =>
    ({
      id: 1,
      status: "confirmed",
      date: addDays(day, 1),
      startMin: 18 * 60,
      endMin: 19 * 60,
      endHour: 19,
      venueTimeZone: KL,
      venueName: "Arena",
      courtName: "Court 2",
      sport: "badminton",
      classId: null,
      coachId: null,
      classTitle: null,
      coachName: null,
      openGameId: null,
      ...over,
    }) as Parameters<typeof bookingEntries>[0][number];

  it("are for the account unless others are recorded as taking part, say what they are, and link to their card", () => {
    const entries = bookingEntries(
      [
        booking(),
        booking({ id: 2, classId: 5, classTitle: "Junior swim", courtName: "Pool 1" }),
        booking({ id: 3, coachId: 4, coachName: "Ravi" }),
        booking({ id: 4, openGameId: 8 }),
      ],
      new Map([[2, [arjun]]])
    );
    expect(entries.map((e) => [e.key, e.kind, e.people, e.link, e.bookingId, e.hosting])).toEqual([
      ["booking-1", "court", [ME], "/account#booking-1", 1, false],
      ["booking-2", "class", [arjun], "/account#booking-2", 2, false],
      ["booking-3", "lesson", [ME], "/account#booking-3", 3, false],
      ["booking-4", "court", [ME], "/account#booking-4", 4, true],
    ]);
    expect(entries[1]).toMatchObject({ classTitle: "Junior swim", court: "Pool 1", venueName: "Arena", zone: KL });
  });

  it("leave out cancelled and past ones", () => {
    const entries = bookingEntries([booking({ status: "cancelled" }), booking({ id: 2, date: "2020-01-01" })], new Map());
    expect(entries).toEqual([]);
  });
});
