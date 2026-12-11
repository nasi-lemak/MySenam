import { buildAgenda, bookingEntries, ME, participantPerson, type AgendaEntry, type AgendaItem, type AgendaPerson } from "./agenda";
import { getDb } from "./db";
import { familySessions } from "./family-bookings";
import type { Locale } from "./i18n";
import { ACTS_FOR } from "./participants";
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
 *   fixtures, of the places the account holds, holds for a child it still acts for, or is the accepted partner on
 *   (as lib/my-matches.ts reads them for *Your matches*, but in a few queries rather than through each competition's
 *   detail; the other side is not named here, only the competition).
 *
 * A child's items come only to an account that acts for the child now (`ACTS_FOR`, or the live guardianship of
 * `familySessions`); nobody else's agenda carries them, and nothing here makes anybody findable. The account's own
 * bookings are passed in, as the account page has already read them (lib/account-summary.ts).
 */

type Place = { person: AgendaPerson };
type Zoned = { time_zone: string | null; lat: number | null; lng: number | null };

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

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

/** A drawn tournament's scheduled group and knockout matches with a day and a time, of the entries the account holds, holds for a child it acts for, or is the partner on. */
async function tournamentMatches(userId: number, since: string): Promise<AgendaEntry[]> {
  const db = getDb();
  const { partneredEntries } = await import("./entry-partners");
  const [held, partnered] = await Promise.all([
    db
      .prepare(
        `SELECT e.id, e.participant_id, p.display_name FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
          WHERE t.status = 'drawn' AND e.status <> 'withdrawn' AND e.user_id = ? AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})`
      )
      .all(userId, userId, userId) as Promise<{ id: number; participant_id: number | null; display_name: string | null }[]>,
    partneredEntries(userId),
  ]);
  const mine = new Map<number, Place>(held.map((e) => [e.id, { person: e.participant_id !== null ? participantPerson(e.participant_id, e.display_name) : ME }]));
  for (const p of partnered) if (!mine.has(p.entryId)) mine.set(p.entryId, { person: p.participantId !== null ? participantPerson(p.participantId, p.childName) : ME });
  if (mine.size === 0) return [];
  const ids = [...mine.keys()];
  const rows = (await db
    .prepare(
      `SELECT m.id, m.tournament_id, m.entry_a, m.entry_b, m.date, m.start_min, COALESCE(m.minutes, t.match_minutes, 60) AS minutes, c.name AS court,
              t.name, t.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament_id JOIN venues v ON v.id = t.venue_id LEFT JOIN courts c ON c.id = m.court_id
        WHERE t.status = 'drawn' AND m.status = 'scheduled' AND m.stage IN ('group', 'knockout') AND m.date >= ? AND m.start_min IS NOT NULL
          AND (m.entry_a IN (${marks(ids.length)}) OR m.entry_b IN (${marks(ids.length)}))`
    )
    .all(since, ...ids, ...ids)) as ({ id: number; tournament_id: number; entry_a: number | null; entry_b: number | null; date: string; start_min: number; minutes: number; court: string | null; name: string; sport: string; venue: string } & Zoned)[];
  return rows.map((r) => ({
    key: `tournament-${r.id}`,
    kind: "match" as const,
    event: r.name,
    classTitle: null,
    coachName: null,
    court: r.court,
    venueName: r.venue,
    sport: r.sport,
    date: r.date,
    startMin: r.start_min,
    endMin: r.start_min + Number(r.minutes),
    zone: venueZoneOf(r),
    // Both sides, where the account answers for both (two children of one guardian).
    people: [r.entry_a, r.entry_b].flatMap((e) => (e !== null && mine.has(e) ? [mine.get(e)!.person] : [])),
    link: `/tournaments/${r.tournament_id}#match-${r.id}`,
    bookingId: null,
    hosting: false,
  }));
}

/** A ladder's accepted challenges with a time (the booking its players attached, the court the venue holds, or the time they agreed), of the places the account holds, holds for a child, captains, or is the partner on. */
async function ladderChallenges(userId: number, since: string, bookingIdOf: Map<string, number>): Promise<AgendaEntry[]> {
  const db = getDb();
  const [{ partneredPlaces }, { laddersByIds, liveBookings }, { holdViews }] = await Promise.all([import("./place-partners"), import("./ladders"), import("./ladder-holds")]);
  const [held, partnered] = await Promise.all([
    db
      .prepare(
        `SELECT lp.id, lp.participant_id, lp.name FROM ladder_players lp LEFT JOIN participants p ON p.id = lp.participant_id LEFT JOIN teams tm ON tm.id = lp.team_id
          WHERE lp.status = 'active'
            AND ((lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})) OR (lp.team_id IS NOT NULL AND tm.captain_user_id = ? AND tm.status = 'active'))`
      )
      .all(userId, userId, userId, userId) as Promise<{ id: number; participant_id: number | null; name: string }[]>,
    partneredPlaces(userId, "ladder"),
  ]);
  const mine = new Map<number, Place>(held.map((p) => [p.id, { person: p.participant_id !== null ? participantPerson(p.participant_id, p.name) : ME }]));
  for (const p of partnered) if (!mine.has(p.playerId)) mine.set(p.playerId, { person: ME });
  if (mine.size === 0) return [];
  const ids = [...mine.keys()];
  const rows = (await db
    .prepare(
      `SELECT c.id, c.ladder_id, c.challenger, c.challenged, c.agreed_on, c.agreed_min, l.name, l.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM ladder_challenges c JOIN ladders l ON l.id = c.ladder_id JOIN venues v ON v.id = l.venue_id
        WHERE c.status = 'accepted' AND (c.challenger IN (${marks(ids.length)}) OR c.challenged IN (${marks(ids.length)}))`
    )
    .all(...ids, ...ids)) as ({ id: number; ladder_id: number; challenger: number; challenged: number; agreed_on: string | null; agreed_min: number | null; name: string; sport: string; venue: string } & Zoned)[];
  if (rows.length === 0) return [];
  const challengeIds = rows.map((r) => r.id);
  const [ladders, holds, carried] = await Promise.all([laddersByIds(rows.map((r) => r.ladder_id)), holdViews(challengeIds), liveBookings(challengeIds)]);
  const out: AgendaEntry[] = [];
  for (const r of rows) {
    const minutes = ladders.get(r.ladder_id)?.courtTime.matchMinutes ?? 60;
    const booking = carried.get(r.id);
    const hold = holds.get(r.id);
    const when = booking
      ? { date: booking.date, startMin: booking.startMin, endMin: booking.endMin, court: booking.court as string | null, bookingId: bookingIdOf.get(booking.code) ?? null }
      : hold
        ? { date: hold.date, startMin: hold.startMin, endMin: hold.endMin, court: hold.court || null, bookingId: null }
        : r.agreed_on && r.agreed_min !== null
          ? { date: r.agreed_on, startMin: r.agreed_min, endMin: r.agreed_min + minutes, court: null, bookingId: null }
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
      zone: venueZoneOf(r),
      people: [r.challenger, r.challenged].flatMap((p) => (mine.has(p) ? [mine.get(p)!.person] : [])),
      link: `/ladders/${r.ladder_id}#challenge-${r.id}`,
      bookingId: when.bookingId,
      hosting: false,
    });
  }
  return out;
}

/** A league of teams' scheduled fixtures, of the teams the account is on or has put a child on whom it still acts for. */
async function teamFixtures(userId: number, since: string): Promise<AgendaEntry[]> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT x.id AS league_team_id, m.user_id, m.participant_id, p.display_name
         FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
         JOIN team_members m ON m.team_id = t.id AND m.status = 'member' LEFT JOIN participants p ON p.id = m.participant_id
        WHERE x.status = 'entered' AND l.status = 'scheduled'
          AND (m.user_id = ? OR (m.acting_user_id = ? AND m.participant_id IS NOT NULL AND ${ACTS_FOR("p")}))`
    )
    .all(userId, userId, userId, userId)) as { league_team_id: number; user_id: number | null; participant_id: number | null; display_name: string | null }[];
  const teams = new Map<number, AgendaPerson[]>();
  for (const r of rows) {
    const person = r.user_id === userId ? ME : participantPerson(r.participant_id!, r.display_name);
    const had = teams.get(r.league_team_id) ?? [];
    if (!had.some((p) => p.key === person.key)) teams.set(r.league_team_id, [...had, person]);
  }
  if (teams.size === 0) return [];
  const ids = [...teams.keys()];
  const fixtures = (await db
    .prepare(
      `SELECT f.id, f.league_id, f.home_team, f.away_team, f.date, f.start_min, f.minutes, c.name AS court, l.name, l.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM team_fixtures f JOIN team_leagues l ON l.id = f.league_id JOIN venues v ON v.id = l.venue_id LEFT JOIN courts c ON c.id = f.court_id
        WHERE f.status = 'scheduled' AND f.date >= ? AND (f.home_team IN (${marks(ids.length)}) OR f.away_team IN (${marks(ids.length)}))`
    )
    .all(since, ...ids, ...ids)) as ({ id: number; league_id: number; home_team: number; away_team: number; date: string; start_min: number; minutes: number; court: string | null; name: string; sport: string; venue: string } & Zoned)[];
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
    startMin: f.start_min,
    endMin: f.start_min + Number(f.minutes),
    zone: venueZoneOf(f),
    people: [...(teams.get(f.home_team) ?? []), ...(teams.get(f.away_team) ?? [])].filter((p, i, all) => all.findIndex((q) => q.key === p.key) === i),
    link: `/team-leagues/${f.league_id}#fixture-${f.id}`,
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
      kind: s.classTitle ? "class" : "court",
      event: null,
      classTitle: s.classTitle,
      coachName: null,
      court: s.where,
      venueName: s.venueName,
      sport: s.sport,
      date: s.date,
      startMin: s.startMin,
      endMin: s.endMin,
      zone: s.zone,
      people: s.participantIds.map((id, i) => participantPerson(id, s.names[i] ?? null)),
      link: `/account#family-session-${s.bookingId}`,
      bookingId: s.bookingId,
      hosting: false,
    }));
  return buildAgenda([...bookingEntries(bookings, participants), ...theirs, ...played, ...matches, ...challenges, ...fixtures], now.getTime());
}
