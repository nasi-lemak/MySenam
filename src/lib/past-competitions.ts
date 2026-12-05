import { getDb } from "./db";
import { ACTS_FOR } from "./participants";

/**
 * "Past competitions" (docs/features/tournaments.md#past-competitions): on the account page, below *Your matches*, every
 * competition this account played in, or entered somebody it still acts for in, that is over, newest first, each with how it
 * ended for them and a link to its results:
 *
 * - a tournament (a division of a competition included) finished or called off, of its own entry, an entry it made for
 *   somebody it acts for, and a pair's entry it is the accepted partner on (lib/entry-partners.ts), a place on a waiting list
 *   that never got in left out;
 * - a box league's finished seasons, each on its own, of its places, those it holds for people it acts for, and a pair's
 *   place it is the partner on (lib/place-partners.ts);
 * - a team league finished or closed, of a team the account was on (a member who has since left included) or put a child on.
 *
 * Read from each competition's own functions, as its pages read them, so a place here is the place on its page. Nobody else
 * is named: no opponent, and the person the account acts for to it alone (`forName`). Nothing here changes anything.
 * Ladders are not listed: a ladder is a standing order with no finish (known limitations).
 */

export type PastKind = "tournament" | "league" | "team_league";

/** How it ended for this side. */
export type PastOutcome =
  /** Where they finished, of how many; `box` for a box-league season (the place is in that box), and the move it earned. */
  | { kind: "place"; place: number; of: number; box?: number; move?: "up" | "down" | "stay" | null }
  /** Finished with no overall place (out in a group-and-knockout event before its final, or a performance with no result). */
  | { kind: "played" }
  /** Withdrew, or was taken out by the organiser (`retired` or `disqualified`). */
  | { kind: "withdrew" }
  | { kind: "retired" }
  | { kind: "disqualified" }
  /** The organiser called the whole event off. */
  | { kind: "called_off" };

export interface PastCompetition {
  /** Unique in the list: "tournament-12", "league-4-2" (league 4, season 2), "team_league-7". */
  key: string;
  kind: PastKind;
  event: string;
  sport: string;
  venueName: string;
  /** The first and last day it was played on (a season's dates; a tournament's days). */
  startsOn: string;
  endsOn: string;
  /** The person this account acts for who played in it (their name, to this account only), or null for its own. */
  forName: string | null;
  /** On a pair's entry or place held by somebody else, as the partner who accepted. */
  asPartner: boolean;
  /** A box-league season's number. */
  season: number | null;
  outcome: PastOutcome;
  /** Matches decided with this side in them; null where the event has no matches (a performance event). */
  record: { won: number; drawn: number; lost: number } | null;
  /** Its results page. */
  link: string;
}

type Side = { a: number | null; b: number | null; winner: number | null; drawn: boolean };

/** Won, drawn and lost, of the decided matches with `id` on one side and somebody on the other. */
function recordOf(matches: Side[], id: number): { won: number; drawn: number; lost: number } {
  const r = { won: 0, drawn: 0, lost: 0 };
  for (const m of matches) {
    if (m.a === null || m.b === null || (m.a !== id && m.b !== id)) continue;
    if (m.drawn) r.drawn++;
    else if (m.winner === id) r.won++;
    else if (m.winner !== null) r.lost++;
  }
  return r;
}

async function pastTournaments(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { tournamentDetail } = await import("./tournaments");
  const { partneredEntries } = await import("./entry-partners");
  const held = (await db
    .prepare(
      `SELECT e.id, e.tournament_id, e.participant_id, p.display_name FROM tournament_entries e
         JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
        WHERE t.status IN ('finished', 'cancelled') AND e.status <> 'waitlisted' AND e.user_id = ?
          AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; tournament_id: number; participant_id: number | null; display_name: string | null }[];
  const mine = new Map(held.map((e) => [e.id, { tournamentId: e.tournament_id, forName: e.participant_id !== null ? e.display_name : null, asPartner: false }]));
  for (const p of await partneredEntries(userId))
    if (!mine.has(p.entryId)) mine.set(p.entryId, { tournamentId: p.tournamentId, forName: p.childName, asPartner: true });

  const out: PastCompetition[] = [];
  const details = new Map<number, Awaited<ReturnType<typeof tournamentDetail>>>();
  for (const [entryId, e] of mine) {
    if (!details.has(e.tournamentId)) details.set(e.tournamentId, await tournamentDetail(e.tournamentId));
    const d = details.get(e.tournamentId);
    if (!d || (d.status !== "finished" && d.status !== "cancelled")) continue;
    const entry = d.entries.find((x) => x.id === entryId);
    if (!entry || entry.status === "waitlisted") continue;
    const field = d.entries.filter((x) => x.status === "entered").length;
    const played = d.matches.filter((m) => m.status === "done" || m.status === "walkover" || m.status === "retired");
    const sides: Side[] = played.map((m) => ({ a: m.a, b: m.b, winner: m.winner, drawn: m.status === "done" && m.winner === null }));
    const performance = d.format === "performance";
    let outcome: PastOutcome;
    if (d.status === "cancelled") outcome = { kind: "called_off" };
    else if (entry.status === "withdrawn" || entry.out?.reason === "withdrawn") outcome = { kind: "withdrew" };
    else if (entry.out?.reason === "retired") outcome = { kind: "retired" };
    else if (entry.out?.reason === "disqualified") outcome = { kind: "disqualified" };
    else outcome = placeIn(d, entryId, field);
    out.push({
      key: `tournament-${d.id}-${entryId}`,
      kind: "tournament",
      event: d.competition ? `${d.competition.name} · ${d.name}` : d.name,
      sport: d.sport,
      venueName: d.venueName,
      startsOn: d.startsOn,
      endsOn: d.endsOn,
      forName: e.forName,
      asPartner: e.asPartner,
      season: null,
      outcome,
      record: performance || d.status === "cancelled" ? null : recordOf(sides, entryId),
      link: `/tournaments/${d.id}`,
    });
  }
  return out;
}

type Detail = NonNullable<Awaited<ReturnType<typeof import("./tournaments").tournamentDetail>>>;

/** Where an entry finished, by the event's format, as its page ranks it. */
function placeIn(d: Detail, entryId: number, field: number): PastOutcome {
  const at = (place: number | null | undefined, of: number): PastOutcome => (place ? { kind: "place", place, of } : { kind: "played" });
  switch (d.format) {
    case "knockout":
    case "double_elimination":
      return at(d.placings?.find((p) => p.entryId === entryId)?.place, field);
    case "round_robin": {
      const table = d.groups[0]?.table ?? [];
      const i = table.findIndex((s) => s.entryId === entryId);
      return at(i >= 0 ? i + 1 : null, table.length);
    }
    case "swiss":
      return at(d.swiss?.standings.find((s) => s.entryId === entryId)?.rank, d.swiss?.standings.length ?? field);
    case "performance": {
      const ranking = d.performance?.ranking ?? [];
      return at(ranking.find((r) => r.entryId === entryId)?.rank, ranking.length);
    }
    default: {
      // Groups, then a knockout: the final's winner first and its loser second; anybody else has no overall place.
      const final = d.matches.find((m) => m.stage === "knockout" && m.bracket === "main" && m.next === null && m.placement === null && m.winner !== null);
      if (final && final.winner === entryId) return { kind: "place", place: 1, of: field };
      if (final && (final.a === entryId || final.b === entryId)) return { kind: "place", place: 2, of: field };
      return { kind: "played" };
    }
  }
}

async function pastLeagueSeasons(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { leagueDetail } = await import("./leagues");
  const { partneredPlaces } = await import("./place-partners");
  const held = (await db
    .prepare(
      `SELECT lp.id, lp.league_id, lp.name, lp.participant_id FROM league_players lp LEFT JOIN participants p ON p.id = lp.participant_id
        WHERE lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; league_id: number; name: string; participant_id: number | null }[];
  const mine = new Map(held.map((p) => [p.id, { leagueId: p.league_id, forName: p.participant_id !== null ? p.name : null, asPartner: false }]));
  for (const p of await partneredPlaces(userId, "league"))
    if (!mine.has(p.playerId)) mine.set(p.playerId, { leagueId: p.eventId, forName: null, asPartner: true });
  if (mine.size === 0) return [];
  const ids = [...mine.keys()];
  const seasons = (await db
    .prepare(
      `SELECT DISTINCT s.league_id, s.number, lp.player_id FROM league_places lp JOIN league_seasons s ON s.id = lp.season_id
        WHERE s.status = 'finished' AND lp.player_id IN (${ids.map(() => "?").join(", ")})`
    )
    .all(...ids)) as { league_id: number; number: number; player_id: number }[];
  const out: PastCompetition[] = [];
  for (const s of seasons) {
    const d = await leagueDetail(s.league_id, { season: s.number });
    if (!d?.viewing || d.viewing.status !== "finished" || d.viewing.number !== s.number) continue;
    const place = d.places.find((p) => p.playerId === s.player_id);
    if (!place) continue;
    const box = d.boxes.find((b) => b.boxNo === place.boxNo);
    const standing = box?.table.find((x) => x.entryId === s.player_id);
    const e = mine.get(s.player_id)!;
    out.push({
      key: `league-${d.id}-${s.number}-${s.player_id}`,
      kind: "league",
      event: d.name,
      sport: d.sport,
      venueName: d.venueName,
      startsOn: d.viewing.startsOn,
      endsOn: d.viewing.endsOn,
      forName: e.forName,
      asPartner: e.asPartner,
      season: s.number,
      outcome: place.withdrawn
        ? { kind: "withdrew" }
        : place.finish
          ? { kind: "place", place: place.finish, of: box?.table.filter((x) => !d.places.find((p) => p.playerId === x.entryId)?.withdrawn).length ?? place.finish, box: place.boxNo, move: place.move }
          : { kind: "played" },
      record: standing ? { won: standing.won, drawn: standing.drawn, lost: standing.lost } : null,
      link: `/leagues/${d.id}?season=${s.number}`,
    });
  }
  return out;
}

async function pastTeamLeagues(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { teamLeagueDetail } = await import("./team-leagues");
  // On the team themself (still, or until they left), or only through a child they put on it: then the child's name, to them.
  const rows = (await db
    .prepare(
      `SELECT DISTINCT x.league_id, x.id AS league_team_id, x.status AS team_status, m.user_id, p.display_name
         FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
         JOIN team_members m ON m.team_id = t.id AND m.status IN ('member', 'left') LEFT JOIN participants p ON p.id = m.participant_id
        WHERE l.status IN ('finished', 'closed') AND (m.user_id = ? OR (m.acting_user_id = ? AND (m.participant_id IS NULL OR ${ACTS_FOR("p")})))`
    )
    .all(userId, userId, userId, userId)) as { league_id: number; league_team_id: number; team_status: string; user_id: number | null; display_name: string | null }[];
  const forOf = new Map<number, string | null>();
  for (const r of rows) {
    const before = forOf.get(r.league_team_id);
    if (r.user_id === userId || before === null) forOf.set(r.league_team_id, null);
    else forOf.set(r.league_team_id, before ? `${before}, ${r.display_name ?? ""}` : (r.display_name ?? null));
  }
  const out: PastCompetition[] = [];
  for (const leagueId of new Set(rows.map((r) => r.league_id))) {
    const d = await teamLeagueDetail(leagueId);
    if (!d || (d.status !== "finished" && d.status !== "closed")) continue;
    const ranked = d.standings.filter((s) => !s.withdrawn);
    const days = d.fixtures.map((f) => f.date).sort();
    for (const r of rows.filter((x) => x.league_id === leagueId)) {
      if (out.some((o) => o.key === `team_league-${leagueId}-${r.league_team_id}`)) continue;
      const standing = d.standings.find((s) => s.leagueTeamId === r.league_team_id);
      const withdrawn = r.team_status === "withdrawn" || standing?.withdrawn === true;
      out.push({
        key: `team_league-${leagueId}-${r.league_team_id}`,
        kind: "team_league",
        event: d.name,
        sport: d.sport,
        venueName: d.venueName,
        startsOn: days[0] ?? d.startsOn,
        endsOn: days[days.length - 1] ?? d.endsOn,
        forName: forOf.get(r.league_team_id) ?? null,
        asPartner: false,
        season: null,
        outcome: withdrawn ? { kind: "withdrew" } : standing ? { kind: "place", place: standing.position, of: ranked.length } : { kind: "played" },
        record: standing ? { won: standing.won, drawn: standing.drawn, lost: standing.lost } : null,
        link: `/team-leagues/${d.id}`,
      });
    }
  }
  return out;
}

/** Every competition this account, or somebody it acts for, played in that is over: the latest to end first. */
export async function pastCompetitions(userId: number): Promise<PastCompetition[]> {
  const all = [...(await pastTournaments(userId)), ...(await pastLeagueSeasons(userId)), ...(await pastTeamLeagues(userId))];
  return all.sort((a, b) => b.endsOn.localeCompare(a.endsOn) || b.startsOn.localeCompare(a.startsOn) || a.key.localeCompare(b.key));
}
