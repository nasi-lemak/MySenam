import { buildAgenda, bookingEntries, ME, participantPerson, type AgendaEntry, type AgendaItem, type AgendaPerson } from "./agenda";
import { getDb } from "./db";
import { familySessions } from "./family-bookings";
import type { Locale } from "./i18n";
import { myEntries, myLeagueTeams, myPlaces, openChallengesOf, openFixturesOf, tournamentMatchesOf, type MySide } from "./my-sides";
import { ACCOUNT_BOOKING, type UserBookingRow } from "./store";
import { addDays, todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * What a person's agenda is made of (lib/agenda.ts; docs/features/booking.md#your-agenda), read in a fixed number of
 * queries however many bookings, children, games or competitions there are, sixteen at most
 * (`tests/agenda-reads.test.ts` counts them):
 *
 * - who takes part in each of the account's bookings still to come (`booking_participants`, one query);
 * - the sessions of the children the account is a live guardian of that somebody else booked (lib/family-bookings.ts
 *   `familySessions`, one query: only this guardian's own children, never anybody else on the booking);
 * - open games the account hosts or has a place in (one query), not those on its own bookings, which are already there;
 * - competition matches with a day and a time still to be played: a drawn tournament's scheduled matches, a ladder's
 *   accepted challenges with a booking, a court the venue holds or an agreed time, and a team league's scheduled
 *   fixtures, of the places the account holds, holds for a child it still acts for, or is the accepted partner on:
 *   which are the account's is lib/my-sides.ts's answer, the one *Your matches* (lib/my-matches.ts) takes too (B145);
 *   the other side is not named here, only the competition.
 *
 * A child's items come only to an account that acts for the child now (`ACTS_FOR`, or the live guardianship of
 * `familySessions`); nobody else's agenda carries them, and nothing here makes anybody findable. The account's own
 * bookings are passed in, as the account page has already read them (lib/account-summary.ts).
 */

type Zoned = { time_zone: string | null; lat: number | null; lng: number | null };

/** Who takes part in each of the account's bookings still to come: its customer (the account) and the participants on it. */
async function takingPart(userId: number, since: string): Promise<Map<number, AgendaPerson[]>> {
  const rows = (await getDb()
    .prepare(
      `SELECT bp.booking_id, bp.takes_part_as, bp.participant_id, bp.name FROM booking_participants bp JOIN bookings b ON b.id = bp.booking_id
        WHERE b.status = 'confirmed' AND b.date >= ? AND ${ACCOUNT_BOOKING("b")} ORDER BY bp.booking_id, bp.id`
    )
    .all(since, userId, userId)) as { booking_id: number; takes_part_as: "customer" | "participant"; participant_id: number | null; name: string | null }[];
  const out = new Map<number, AgendaPerson[]>();
  for (const r of rows) {
    // A participant whose record was erased takes a place for nobody.
    const person = r.takes_part_as === "customer" ? ME : r.participant_id !== null ? participantPerson(r.participant_id, r.name) : null;
    if (person) out.set(r.booking_id, [...(out.get(r.booking_id) ?? []), person]);
    else if (!out.has(r.booking_id)) out.set(r.booking_id, []);
  }
  return out;
}

/** The open games the account hosts or has an accepted place in, at the time their players see (a game being moved keeps its old time until the move is agreed). */
async function games(userId: number, since: string, own: Set<number>): Promise<AgendaEntry[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT g.id, g.host_id, g.booking_id, b.sport, COALESCE(g.was_date, b.date) AS date, COALESCE(g.was_start_min, b.start_min) AS start_min,
              COALESCE(g.was_end_min, b.end_min) AS end_min, c.name AS court, b.lane_on_arrival, ci.checked_in_at, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
         LEFT JOIN check_ins ci ON ci.booking_id = b.id
        WHERE g.status <> 'cancelled' AND b.status = 'confirmed' AND COALESCE(g.was_date, b.date) >= ?
          AND (g.host_id = ? OR EXISTS (SELECT 1 FROM open_game_players p WHERE p.game_id = g.id AND p.user_id = ? AND p.status = 'accepted'))
        ORDER BY 5, 6, g.id LIMIT 200`
    )
    .all(since, userId, userId)) as ({ id: number; host_id: number; booking_id: number; sport: string; date: string; start_min: number; end_min: number; court: string; lane_on_arrival: boolean | null; checked_in_at: string | null; venue: string } & Zoned)[];
  return rows
    .filter((r) => !own.has(r.booking_id))
    .map((r) => ({
      key: `game-${r.id}`,
      kind: "game" as const,
      event: null,
      classTitle: null,
      coachName: null,
      // A lane given on arrival is not named before check-in (lib/lanes.ts).
      court: r.lane_on_arrival === true && !r.checked_in_at ? null : r.court,
      venueName: r.venue,
      sport: r.sport,
      date: r.date,
      startMin: r.start_min,
      endMin: r.end_min,
      zone: venueZoneOf(r),
      people: [ME],
      link: `/games?game=${r.id}`,
      bookingId: r.booking_id,
      hosting: r.host_id === userId,
    }));
}

/** A drawn tournament's scheduled group and knockout matches with a day and a time, of the entries the account holds, holds for a child it acts for, or is the partner on (lib/my-sides.ts, as *Your matches* reads them). */
async function tournamentMatches(userId: number, since: string): Promise<AgendaEntry[]> {
  const entries = await myEntries(userId);
  const person = (side: MySide): AgendaPerson => (side.participantId !== null ? participantPerson(side.participantId, side.name) : ME);
  const rows = (await tournamentMatchesOf([...entries.keys()])).filter((r) => r.date !== null && r.date >= since && r.startMin !== null);
  return rows.map((r) => ({
    key: `tournament-${r.id}`,
    kind: "match" as const,
    event: r.name,
    classTitle: null,
    coachName: null,
    court: r.court,
    venueName: r.venue,
    sport: r.sport,
    date: r.date!,
    startMin: r.startMin!,
    endMin: r.startMin! + r.minutes,
    zone: venueZoneOf({ time_zone: r.timeZone, lat: r.lat, lng: r.lng }),
    // Both sides, where the account answers for both (two children of one guardian).
    people: [r.entryA, r.entryB].flatMap((e) => (e !== null && entries.has(e) ? [person(entries.get(e)!)] : [])),
    link: `/tournaments/${r.tournamentId}#match-${r.id}`,
    bookingId: null,
    hosting: false,
  }));
}

/** A ladder's accepted challenges with a time (the booking its players attached, the court the venue holds, or the time they agreed), of the places the account holds, holds for a child, captains, or is the partner on (lib/my-sides.ts). */
async function ladderChallenges(userId: number, since: string, bookingIdOf: Map<string, number>): Promise<AgendaEntry[]> {
  const [{ laddersByIds, liveBookings }, { holdViews }] = await Promise.all([import("./ladders"), import("./ladder-holds")]);
  const places = await myPlaces(userId, "ladder");
  // A pair's place it is the partner on is the account's own to play.
  const person = (side: MySide): AgendaPerson => (side.participantId !== null && !side.asPartner ? participantPerson(side.participantId, side.name) : ME);
  const rows = (await openChallengesOf([...places.keys()])).filter((c) => c.status === "accepted");
  if (rows.length === 0) return [];
  const challengeIds = rows.map((r) => r.id);
  const [ladders, holds, carried] = await Promise.all([laddersByIds(rows.map((r) => r.ladderId)), holdViews(challengeIds), liveBookings(challengeIds)]);
  const out: AgendaEntry[] = [];
  for (const r of rows) {
    const minutes = ladders.get(r.ladderId)?.courtTime.matchMinutes ?? 60;
    const booking = carried.get(r.id);
    const hold = holds.get(r.id);
    const when = booking
      ? { date: booking.date, startMin: booking.startMin, endMin: booking.endMin, court: booking.court as string | null, bookingId: bookingIdOf.get(booking.code) ?? null }
      : hold
        ? { date: hold.date, startMin: hold.startMin, endMin: hold.endMin, court: hold.court || null, bookingId: null }
        : r.agreedOn && r.agreedMin !== null
          ? { date: r.agreedOn, startMin: r.agreedMin, endMin: r.agreedMin + minutes, court: null, bookingId: null }
          : null;
    if (!when || when.date < since) continue;
    out.push({
      key: `ladder-${r.id}`,
      kind: "challenge",
      event: r.name,
      classTitle: null,
      coachName: null,
      court: when.court,
      venueName: r.venue,
      sport: r.sport,
      date: when.date,
      startMin: when.startMin,
      endMin: when.endMin,
      zone: venueZoneOf({ time_zone: r.timeZone, lat: r.lat, lng: r.lng }),
      people: [r.challenger, r.challenged].flatMap((p) => (places.has(p) ? [person(places.get(p)!)] : [])),
      link: `/ladders/${r.ladderId}#challenge-${r.id}`,
      bookingId: when.bookingId,
      hosting: false,
    });
  }
  return out;
}

/** A league of teams' scheduled fixtures, of the teams the account is on or a child it acts for now is on (lib/my-sides.ts, S41, ADR 0102). */
async function teamFixtures(userId: number, since: string): Promise<AgendaEntry[]> {
  const mine = await myLeagueTeams(userId);
  const teams = new Map([...mine].map(([id, t]) => [id, t.people.map((p): AgendaPerson => (p.participantId === null ? ME : participantPerson(p.participantId, p.name)))]));
  const fixtures = (await openFixturesOf([...teams.keys()])).filter((f) => f.status === "scheduled" && f.date >= since);
  return fixtures.map((f) => ({
    key: `team_league-${f.id}`,
    kind: "fixture" as const,
    event: f.name,
    classTitle: null,
    coachName: null,
    court: f.court,
    venueName: f.venue,
    sport: f.sport,
    date: f.date,
    startMin: f.startMin,
    endMin: f.startMin + f.minutes,
    zone: venueZoneOf({ time_zone: f.timeZone, lat: f.lat, lng: f.lng }),
    people: [...(teams.get(f.home) ?? []), ...(teams.get(f.away) ?? [])].filter((p, i, all) => all.findIndex((q) => q.key === p.key) === i),
    link: `/team-leagues/${f.leagueId}#fixture-${f.id}`,
    bookingId: null,
    hosting: false,
  }));
}

/**
 * The account's agenda (lib/agenda.ts `buildAgenda`): its own bookings still to come, as the account page read them,
 * and everything else it has coming that has a time. `locale` names a lane given on arrival in the reader's words.
 */
export async function accountAgenda(userId: number, bookings: UserBookingRow[], opts: { locale?: Locale; now?: Date } = {}): Promise<AgendaItem[]> {
  const now = opts.now ?? new Date();
  // From yesterday on the install's clock: what is under way now, in any venue's time zone, is not missed; `buildAgenda` drops what has ended.
  const since = addDays(todayISO(), -1);
  const own = new Set(bookings.map((b) => b.id));
  const bookingIdOf = new Map(bookings.map((b) => [b.code, b.id]));
  const [participants, family, played, matches, challenges, fixtures] = await Promise.all([
    takingPart(userId, since),
    familySessions(userId, opts.locale ?? "en", now),
    games(userId, since, own),
    tournamentMatches(userId, since),
    ladderChallenges(userId, since, bookingIdOf),
    teamFixtures(userId, since),
  ]);
  // A child's session somebody else booked: for the children of this guardian on it, never anybody else.
  const theirs: AgendaEntry[] = family
    .filter((s) => !own.has(s.bookingId))
    .map((s) => ({
      key: `booking-${s.bookingId}`,
      // A lesson the other guardian booked is a lesson, with its coach, as on the booker's own agenda (B144).
      kind: s.classTitle ? "class" : s.coachName ? "lesson" : "court",
      event: null,
      classTitle: s.classTitle,
      coachName: s.coachName,
      court: s.where,
      venueName: s.venueName,
      sport: s.sport,
      date: s.date,
      startMin: s.startMin,
      endMin: s.endMin,
      zone: s.zone,
      people: s.participantIds.map((id, i) => participantPerson(id, s.names[i] ?? null)),
      link: `/my-booking#family-session-${s.bookingId}`,
      bookingId: s.bookingId,
      hosting: false,
    }));
  return buildAgenda([...bookingEntries(bookings, participants), ...theirs, ...played, ...matches, ...challenges, ...fixtures], now.getTime());
}
