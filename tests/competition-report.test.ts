import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { getDb } from "../src/lib/db";
import { competitionAttendanceReport } from "../src/lib/competition-report";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * B184: the competition and attendance section read from a database through the real queries
 * (lib/competition-report.ts `competitionAttendanceReport`), not only its arithmetic: tournaments (one with a waiting
 * list and withdrawals, one cancelled, one before the period), a box league season and a team league with every status
 * of entry and fixture, bookings checked in, marked no-show, both and neither, class registers with staff, coach and
 * customer marks, and a second venue's records of every kind, which never appear.
 */

const FROM = "2026-11-01";
const TO = "2026-11-30";
const TODAY = "2026-12-15";
let venueId: number;
let otherVenue: number;
let n = 0;
const db = () => getDb();

async function venueWithCourts(name: string): Promise<{ venue: number; badminton: number; futsal: number }> {
  const v = await createVenue({ name, area: "PJ", address: `${name} road`, phone: `03123${String(++n).padStart(5, "0")}`, openHour: 8, closeHour: 22 });
  if (!v.ok) throw new Error(v.error);
  const court = async (sport: string) => {
    const c = await createCourt({ venueId: v.venue.id, name: `${name} ${sport}`, sport: sport as never, offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    return c.court.id;
  };
  return { venue: v.venue.id, badminton: await court("badminton"), futsal: await court("futsal") };
}

const insert = async (sql: string, ...args: unknown[]): Promise<number> =>
  Number(((await db().prepare(`${sql} RETURNING id`).get(...args)) as { id: number }).id);

async function tournament(venue: number, sport: string, startsOn: string, status: string, entries: string[], matches: string[]): Promise<number> {
  const id = await insert(
    "INSERT INTO tournaments (venue_id, name, sport, format, max_entries, starts_on, ends_on, start_min, end_min, status) VALUES (?, ?, ?, 'knockout', 16, ?, ?, 540, 1080, ?)",
    venue,
    `Cup ${++n}`,
    sport,
    startsOn,
    startsOn,
    status
  );
  for (const s of entries) await insert("INSERT INTO tournament_entries (tournament_id, name, status) VALUES (?, ?, ?)", id, `Entrant ${++n}`, s);
  let position = 0;
  for (const s of matches) await insert("INSERT INTO tournament_matches (tournament_id, stage, round, position, status) VALUES (?, 'knockout', 1, ?, ?)", id, ++position, s);
  return id;
}

async function boxSeason(venue: number, sport: string, startsOn: string, places: boolean[], matches: string[]): Promise<void> {
  const league = await insert("INSERT INTO leagues (venue_id, name, sport) VALUES (?, ?, ?)", venue, `Box ${++n}`, sport);
  const season = await insert("INSERT INTO league_seasons (league_id, number, starts_on, ends_on) VALUES (?, 1, ?, ?)", league, startsOn, addDays(startsOn, 27));
  const players: number[] = [];
  for (const withdrawn of places) {
    const player = await insert("INSERT INTO league_players (league_id, name) VALUES (?, ?)", league, `Player ${++n}`);
    players.push(player);
    await insert(`INSERT INTO league_places (season_id, player_id, box_no, withdrawn_at) VALUES (?, ?, 1, ${withdrawn ? "datetime('now')" : "NULL"})`, season, player);
  }
  // Every pair of players once, as many as there are statuses.
  const pairs: [number, number][] = [];
  for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) pairs.push([players[i], players[j]]);
  for (const [k, s] of matches.entries()) await insert("INSERT INTO league_matches (season_id, box_no, player_a, player_b, status) VALUES (?, 1, ?, ?, ?)", season, pairs[k][0], pairs[k][1], s);
}

async function teamLeague(venue: number, sport: string, startsOn: string, teams: string[], fixtures: string[]): Promise<void> {
  const league = await insert(
    "INSERT INTO team_leagues (venue_id, name, sport, rules, rubbers, table_rules, starts_on, ends_on) VALUES (?, ?, ?, '{}', '[]', '{}', ?, ?)",
    venue,
    `Team league ${++n}`,
    sport,
    startsOn,
    addDays(startsOn, 60)
  );
  const ids: number[] = [];
  for (const s of teams) ids.push(await insert("INSERT INTO team_league_teams (league_id, name, status) VALUES (?, ?, ?)", league, `Team ${++n}`, s));
  for (const [k, s] of fixtures.entries())
    await insert(
      "INSERT INTO team_fixtures (league_id, round_no, home_team, away_team, date, start_min, minutes, status) VALUES (?, ?, ?, ?, ?, 1200, 90, ?)",
      league,
      k + 1,
      ids[k % 2],
      ids[(k % 2) + 1],
      addDays(startsOn, k * 7),
      s
    );
}

/**
 * A booking played on `date`: made ahead in a slot of its own (bookings cannot be made in the past, nor two in one
 * slot), then moved there. The hour it was made at does not matter to attendance.
 */
let slot = 0;
async function bookingOn(court: number, date: string, set: string = ""): Promise<number> {
  const k = slot++;
  const made = await createBooking({ courtId: court, date: addDays(todayISO(), 1 + (k % 10)), hours: [8 + Math.floor(k / 10)], name: "Attendee", phone: `0179${String(++n).padStart(6, "0")}` });
  if (!made.ok) throw new Error(made.error);
  await db().prepare(`UPDATE bookings SET date = ?${set ? `, ${set}` : ""} WHERE id = ?`).run(date, made.booking.id);
  return made.booking.id;
}

const checkIn = (booking: number) => insert("INSERT INTO check_ins (booking_id) VALUES (?)", booking);

async function classSession(court: number, date: string, status: string, sport = "badminton"): Promise<number> {
  return insert(
    "INSERT INTO classes (court_id, name, instructor, date, start_min, end_min, capacity, price, status, sport) VALUES (?, 'Juniors', 'Coach', ?, 1020, 1080, 8, 20, ?, ?)",
    court,
    date,
    status,
    sport
  );
}

async function mark(venue: number, kind: "class" | "lesson", session: number, date: string, value: string, by: string, booking: number | null = null): Promise<void> {
  await insert(
    "INSERT INTO attendance_marks (kind, session_id, venue_id, session_date, person_key, mark, marked_by_kind, marked_by_name, booking_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'Someone', ?)",
    kind,
    session,
    venue,
    date,
    `w:${++n}`,
    value,
    by,
    booking
  );
}

/** Every kind of record, at a venue: the same at the other venue, which must never show. */
async function fixture(): Promise<number> {
  const { venue, badminton, futsal } = await venueWithCourts(`Hall ${n}`);
  // Two tournaments in the period: entries entered, waiting and withdrawn; matches done, walkover, retired, scheduled and a bye.
  await tournament(venue, "badminton", "2026-11-05", "drawn", ["entered", "entered", "entered", "waitlisted", "withdrawn"], ["done", "done", "walkover", "retired", "scheduled", "bye"]);
  await tournament(venue, "badminton", "2026-11-20", "open", ["entered", "entered"], ["done"]);
  // Cancelled: an event, with none of its entries or fixtures counted.
  await tournament(venue, "badminton", "2026-11-10", "cancelled", ["entered", "entered", "entered", "entered"], ["done", "scheduled"]);
  // Started before the period: not in it at all.
  await tournament(venue, "badminton", "2026-10-15", "finished", ["entered", "entered"], ["done"]);
  // A box league season: four places, one withdrawn; every status of match.
  await boxSeason(venue, "badminton", "2026-11-03", [false, false, false, true], ["confirmed", "confirmed", "walkover", "unplayed", "reported", "disputed"]);
  await boxSeason(venue, "badminton", "2026-12-03", [false, false], ["confirmed"]);
  // A team league: three teams entered and one withdrawn; every status of fixture, a void one left out.
  await teamLeague(venue, "futsal", "2026-11-08", ["entered", "entered", "entered", "withdrawn"], ["confirmed", "forfeit", "scheduled", "reported", "disputed", "void"]);

  // Bookings played on 10 November: checked in; no-show; both (the no-show wins); neither.
  await checkIn(await bookingOn(badminton, "2026-11-10"));
  await bookingOn(badminton, "2026-11-10", "no_show = 1");
  await checkIn(await bookingOn(badminton, "2026-11-10", "no_show = 1"));
  await bookingOn(badminton, "2026-11-10");
  await bookingOn(futsal, "2026-11-11");
  // Not counted: cancelled, a test, and one played after the period.
  await bookingOn(badminton, "2026-11-12", "status = 'cancelled'");
  await checkIn(await bookingOn(badminton, "2026-11-12", "test = true"));
  await checkIn(await bookingOn(badminton, "2026-12-01"));

  // Class registers: one class marked by staff, a coach and a customer's absence notice; one unmarked; one cancelled.
  const marked = await classSession(badminton, "2026-11-12", "scheduled");
  await mark(venue, "class", marked, "2026-11-12", "present", "staff");
  await mark(venue, "class", marked, "2026-11-12", "present", "coach");
  await mark(venue, "class", marked, "2026-11-12", "late", "coach");
  await mark(venue, "class", marked, "2026-11-12", "absent", "staff");
  await mark(venue, "class", marked, "2026-11-12", "excused", "staff");
  await mark(venue, "class", marked, "2026-11-12", "excused", "customer");
  // A test booking's mark is left out.
  const test = await bookingOn(badminton, "2026-11-12", "test = true");
  await mark(venue, "class", marked, "2026-11-12", "present", "staff", test);
  await classSession(badminton, "2026-11-19", "scheduled");
  const cancelled = await classSession(badminton, "2026-11-26", "cancelled");
  await mark(venue, "class", cancelled, "2026-11-26", "present", "staff");
  // A coached lesson, marked present by its coach.
  const coach = await insert("INSERT INTO coaches (venue_id, name, sports, rate) VALUES (?, 'Coach Lee', 'badminton', 50)", venue);
  const lesson = await bookingOn(badminton, "2026-11-13", `coach_id = ${coach}`);
  await mark(venue, "lesson", lesson, "2026-11-13", "present", "coach", lesson);
  return venue;
}

beforeAll(async () => {
  venueId = await fixture();
  otherVenue = await fixture();
});

describe("competitionAttendanceReport against the database (B184)", () => {
  it("counts each kind of competition starting in the period, by sport, with every status where it belongs", async () => {
    const r = await competitionAttendanceReport(venueId, FROM, TO, TODAY);
    expect(r.competitions).toEqual([
      // Box league: three entries and one withdrawn; six fixtures, two results, one walkover, two to play, one disputed.
      { kind: "box", sport: "badminton", events: 1, cancelled: 0, entries: 3, waiting: 0, withdrawn: 1, fixtures: 6, results: 2, administrative: 1, pending: 2, disputed: 1 },
      // Team league: the void fixture left out; a forfeit is administrative, not a result.
      { kind: "team", sport: "futsal", events: 1, cancelled: 0, entries: 3, waiting: 0, withdrawn: 1, fixtures: 5, results: 1, administrative: 1, pending: 2, disputed: 1 },
      // Three tournaments start in the period (one cancelled, which counts no entry or fixture); the bye is not a fixture.
      { kind: "tournament", sport: "badminton", events: 3, cancelled: 1, entries: 5, waiting: 1, withdrawn: 1, fixtures: 6, results: 3, administrative: 2, pending: 1, disputed: 0 },
    ]);
  });

  it("reads booking attendance to the period's end: a check-in, a no-show (which wins over a check-in) and nothing recorded", async () => {
    const r = await competitionAttendanceReport(venueId, FROM, TO, TODAY);
    expect(r.attendanceThrough).toBe(TO);
    expect(r.bookings).toEqual([
      // Five standing bookings at the venue before the period ends; the cancelled and the test are not among them.
      { sport: "badminton", bookings: 5, checkedIn: 1, noShow: 2, unrecorded: 2 },
      { sport: "futsal", bookings: 1, checkedIn: 0, noShow: 0, unrecorded: 1 },
    ]);
  });

  it("reads registers by their session, staff and coach marks as declared and a customer's notice apart", async () => {
    const r = await competitionAttendanceReport(venueId, FROM, TO, TODAY);
    expect(r.registers).toEqual([
      // Two scheduled classes, one of them marked; the cancelled class and the test booking's mark are not counted.
      { kind: "class", sport: "badminton", sessions: 2, markedSessions: 1, present: 2, late: 1, absent: 1, excused: 1, customerExcused: 1 },
      { kind: "lesson", sport: "badminton", sessions: 1, markedSessions: 1, present: 1, late: 0, absent: 0, excused: 0, customerExcused: 0 },
    ]);
  });

  it("stops attendance at yesterday, in a period running to today, and has none for a period not begun", async () => {
    const r = await competitionAttendanceReport(venueId, FROM, TO, "2026-11-11");
    expect(r.attendanceThrough).toBe("2026-11-10");
    expect(r.bookings).toEqual([{ sport: "badminton", bookings: 4, checkedIn: 1, noShow: 2, unrecorded: 1 }]);
    expect(r.registers).toEqual([]);
    const ahead = await competitionAttendanceReport(venueId, FROM, TO, FROM);
    expect(ahead).toMatchObject({ attendanceThrough: null, bookings: [], registers: [] });
    // Competitions are counted for the whole event whether or not it has finished.
    expect(ahead.competitions).toHaveLength(3);
  });

  it("never counts another venue's records, and each venue's alone are the same", async () => {
    const mine = await competitionAttendanceReport(venueId, FROM, TO, TODAY);
    const theirs = await competitionAttendanceReport(otherVenue, FROM, TO, TODAY);
    // The two venues were given identical records: if a join leaked, one would read double.
    expect(theirs).toEqual(mine);
    const nobody = await createVenue({ name: "No records", area: "PJ", address: "x", phone: "0312999999" });
    if (!nobody.ok) throw new Error(nobody.error);
    expect(await competitionAttendanceReport(nobody.venue.id, FROM, TO, TODAY)).toEqual({ competitions: [], attendanceThrough: TO, bookings: [], registers: [] });
  });
});
