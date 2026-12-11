import { getDb } from "./db";
import type { PartnerHistory } from "./entry-partners";
import { ACTS_FOR, TEAM_MEMBER_FOR, teamMemberArgs } from "./participants";

/**
 * "Past competitions" (docs/features/tournaments.md#past-competitions): on the account page, below *Your matches*, every
 * competition this account played in, or entered somebody it still acts for in, that is over, newest first, each with how it
 * ended for them and a link to its results:
 *
 * - a tournament (a division of a competition included) finished or called off, of its own entry, an entry it made for
 *   somebody it acts for, and a pair's entry it is or was the accepted partner on (lib/entry-partners.ts), a place on a waiting list
 *   that never got in left out;
 * - a box league's finished seasons, each on its own, of its places, those it holds for people it acts for, and a pair's
 *   place it is or was the partner on (lib/place-partners.ts);
 * - a team league finished or closed, of a team the account was on (a member who has since left or was taken off included) or a
 *   child it acts for now was on;
 * - a ladder's ended seasons, each on its own, of its places (a team's on a ladder of teams, as for a team league), those it
 *   holds for people it acts for, and a pair's place it is the partner on: the rank in the season's archived final order, or
 *   that the place came off the ladder during the season (its log says so).
 *
 * A pair's place partnered counts while partnering it and after: a former partner keeps each event or season they played in,
 * their record being the matches played while the partnership was live, and the pair's place only if they partnered all of
 * them (otherwise *took part*); a partnership that never played is not listed once it has ended (ADR 0098,
 * lib/entry-partners.ts `partnerHistory`).
 *
 * Read from each competition's own functions, as its pages read them, so a place here is the place on its page. Nobody else
 * is named: no opponent, and the person the account acts for to it alone (`forName`). Nothing here changes anything.
 */

export type PastKind = "tournament" | "league" | "ladder" | "team_league";

/** How it ended for this side. */
export type PastOutcome =
  /**
   * Where they finished, of how many; `box` for a box-league season (the place is in that box), and the move it earned;
   * `group` for an entry of a group-and-knockout event out in the groups (the place is in that group's table, none across groups).
   */
  | { kind: "place"; place: number; of: number; box?: number; move?: "up" | "down" | "stay" | null; group?: number }
  /** Went out in a group-and-knockout event's knockout before its final: the round (of `rounds`, the last being the final). */
  | { kind: "knocked_out"; round: number; rounds: number }
  /** Finished with no place shown (a performance with no result, or an event whose results are under review). */
  | { kind: "played" }
  /** Withdrew, or was taken out by the organiser (`retired` or `disqualified`). */
  | { kind: "withdrew" }
  | { kind: "retired" }
  | { kind: "disqualified" }
  /** Came off a ladder before its season ended (left it, or taken off by the venue). */
  | { kind: "off_ladder" }
  /** The organiser called the whole event off. */
  | { kind: "called_off" };

export interface PastCompetition {
  /** Unique in the list: "tournament-12-30" (tournament 12, entry 30), "league-4-2-9" (league 4, season 2, place 9), "ladder-3-1-5", "team_league-7-2". */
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
  /** A box-league or ladder season's number. */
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

/** A place the account holds (`partner` null) or is, or was, the accepted partner on. */
interface Held {
  eventId: number;
  forName: string | null;
  partner: PartnerHistory | null;
}

/**
 * The part of a place's played matches that is this account's: all of them for its own place; for a pair it partnered, those
 * played while the partnership was live (ADR 0098), and none listed at all if it played none of them, unless it is still the
 * partner of a place that played nothing (an event called off, a performance). `whole`: it partnered every one of them, so the
 * pair's place is theirs too.
 */
function shareOf<M extends { id: number }>(partner: PartnerHistory | null, matches: M[]): { matches: M[]; whole: boolean } | null {
  if (!partner) return { matches, whole: true };
  const mine = matches.filter((m) => partner.played(m.id));
  if (mine.length === 0) return partner.live && matches.length === 0 ? { matches: [], whole: true } : null;
  return { matches: mine, whole: mine.length === matches.length };
}

async function pastTournaments(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { tournamentDetail } = await import("./tournaments");
  const { partnerHistory } = await import("./entry-partners");
  const held = (await db
    .prepare(
      `SELECT e.id, e.tournament_id, e.participant_id, p.display_name FROM tournament_entries e
         JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
        WHERE t.status IN ('finished', 'cancelled') AND e.status <> 'waitlisted' AND e.user_id = ?
          AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; tournament_id: number; participant_id: number | null; display_name: string | null }[];
  const mine = new Map<number, Held>(held.map((e) => [e.id, { eventId: e.tournament_id, forName: e.participant_id !== null ? e.display_name : null, partner: null }]));
  for (const p of await partnerHistory(userId, "tournament")) if (!mine.has(p.placeId)) mine.set(p.placeId, { eventId: p.eventId, forName: p.childName, partner: p });

  const out: PastCompetition[] = [];
  const details = new Map<number, Awaited<ReturnType<typeof tournamentDetail>>>();
  for (const [entryId, e] of mine) {
    if (!details.has(e.eventId)) details.set(e.eventId, await tournamentDetail(e.eventId));
    const d = details.get(e.eventId);
    if (!d || (d.status !== "finished" && d.status !== "cancelled")) continue;
    const entry = d.entries.find((x) => x.id === entryId);
    if (!entry || entry.status === "waitlisted") continue;
    const field = d.entries.filter((x) => x.status === "entered").length;
    const played = d.matches.filter((m) => m.status === "done" || m.status === "walkover" || m.status === "retired");
    const ofEntry = played.filter((m) => m.a === entryId || m.b === entryId);
    const share = shareOf(e.partner, ofEntry);
    if (!share) continue;
    const sides: Side[] = share.matches.map((m) => ({ a: m.a, b: m.b, winner: m.winner, drawn: m.status === "done" && m.winner === null }));
    const performance = d.format === "performance";
    let outcome: PastOutcome;
    if (d.status === "cancelled") outcome = { kind: "called_off" };
    // A former partner who played only part of it: they took part, the pair's place being the pair's.
    else if (!share.whole) outcome = { kind: "played" };
    else if (entry.status === "withdrawn" || entry.out?.reason === "withdrawn") outcome = { kind: "withdrew" };
    else if (entry.out?.reason === "retired") outcome = { kind: "retired" };
    else if (entry.out?.reason === "disqualified") outcome = { kind: "disqualified" };
    // While a correction's open issue is under review its page shows no places, so neither does this.
    else if (d.issues.some((i) => i.status === "open")) outcome = { kind: "played" };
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
      asPartner: e.partner !== null,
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
      // Groups, then a knockout. Its page gives no places (ADR 0032 places a knockout and a double elimination only), so none is
      // made up here: the final's winner and its loser, then the knockout round anybody else went out in, or their place in their
      // own group's table.
      const main = d.matches.filter((m) => m.stage === "knockout" && m.bracket === "main" && m.placement === null);
      const rounds = Math.max(0, ...main.map((m) => m.round));
      const final = main.find((m) => m.round === rounds && m.winner !== null);
      if (final && final.winner === entryId) return { kind: "place", place: 1, of: field };
      if (final && (final.a === entryId || final.b === entryId)) return { kind: "place", place: 2, of: field };
      const lost = main.find((m) => m.winner !== null && m.winner !== entryId && (m.a === entryId || m.b === entryId));
      if (lost) return { kind: "knocked_out", round: lost.round, rounds };
      for (const g of d.groups) {
        const i = g.table.findIndex((s) => s.entryId === entryId);
        if (i >= 0) return { kind: "place", place: i + 1, of: g.table.length, group: g.groupNo };
      }
      return { kind: "played" };
    }
  }
}

type LeagueMatch = { id: number; player_a: number; player_b: number; winner: number | null; status: string };

async function pastLeagueSeasons(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { leagueDetail } = await import("./leagues");
  const { partnerHistory } = await import("./entry-partners");
  const held = (await db
    .prepare(
      `SELECT lp.id, lp.league_id, lp.name, lp.participant_id FROM league_players lp LEFT JOIN participants p ON p.id = lp.participant_id
        WHERE lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; league_id: number; name: string; participant_id: number | null }[];
  const mine = new Map<number, Held>(held.map((p) => [p.id, { eventId: p.league_id, forName: p.participant_id !== null ? p.name : null, partner: null }]));
  // A pair's place partnered (a league never takes a child as the partner): the seasons played while partnering it.
  for (const p of await partnerHistory(userId, "league")) if (!mine.has(p.placeId)) mine.set(p.placeId, { eventId: p.eventId, forName: null, partner: p });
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
    let share: { matches: LeagueMatch[]; whole: boolean } | null = null;
    if (e.partner) {
      const played = (await db
        .prepare(
          `SELECT m.id, m.player_a, m.player_b, m.winner, m.status FROM league_matches m JOIN league_seasons x ON x.id = m.season_id
            WHERE x.league_id = ? AND x.number = ? AND (m.player_a = ? OR m.player_b = ?) AND m.status IN ('reported', 'confirmed', 'disputed', 'walkover')`
        )
        .all(d.id, s.number, s.player_id, s.player_id)) as LeagueMatch[];
      share = shareOf(e.partner, played);
      if (!share || share.matches.length === 0) continue;
    }
    const counted = share?.matches.filter((m) => m.status === "confirmed" || m.status === "walkover");
    out.push({
      key: `league-${d.id}-${s.number}-${s.player_id}`,
      kind: "league",
      event: d.name,
      sport: d.sport,
      venueName: d.venueName,
      startsOn: d.viewing.startsOn,
      endsOn: d.viewing.endsOn,
      forName: e.forName,
      asPartner: e.partner !== null,
      season: s.number,
      outcome: share && !share.whole
        ? { kind: "played" }
        : place.withdrawn
        ? { kind: "withdrew" }
        : place.finish
          ? { kind: "place", place: place.finish, of: box?.table.filter((x) => !d.places.find((p) => p.playerId === x.entryId)?.withdrawn).length ?? place.finish, box: place.boxNo, move: place.move }
          : { kind: "played" },
      record: counted
        ? recordOf(
            counted.map((m) => ({ a: m.player_a, b: m.player_b, winner: m.winner, drawn: m.status === "confirmed" && m.winner === null })),
            s.player_id
          )
        : standing
          ? { won: standing.won, drawn: standing.drawn, lost: standing.lost }
          : null,
      link: `/leagues/${d.id}?season=${s.number}`,
    });
  }
  return out;
}

async function pastTeamLeagues(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { teamLeagueDetail } = await import("./team-leagues");
  // On the team themself (still, or until they left or were taken off: B118), or only through a child they act for now, whoever
  // enrolled them: then the child's name, to them.
  const rows = (await db
    .prepare(
      `SELECT DISTINCT x.league_id, x.id AS league_team_id, x.status AS team_status, m.user_id, p.display_name
         FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
         JOIN team_members m ON m.team_id = t.id AND m.status IN ('member', 'left', 'removed') LEFT JOIN participants p ON p.id = m.participant_id
        WHERE l.status IN ('finished', 'closed') AND ${TEAM_MEMBER_FOR("m")}`
    )
    .all(...teamMemberArgs(userId))) as { league_id: number; league_team_id: number; team_status: string; user_id: number | null; display_name: string | null }[];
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

async function pastLadderSeasons(userId: number): Promise<PastCompetition[]> {
  const db = getDb();
  const { ladderById } = await import("./ladders");
  const { partnerHistory } = await import("./entry-partners");
  // Its own places (left ones too: a season they finished stays theirs), those it holds for people it acts for, a team's it was
  // on or a child it acts for now was on (as for a team league), then a pair's place it is the partner on.
  const held = (await db
    .prepare(
      `SELECT lp.id, lp.ladder_id, lp.participant_id, p.display_name FROM ladder_players lp LEFT JOIN participants p ON p.id = lp.participant_id
        WHERE lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; ladder_id: number; participant_id: number | null; display_name: string | null }[];
  const mine = new Map<number, Held>(held.map((p) => [p.id, { eventId: p.ladder_id, forName: p.participant_id !== null ? p.display_name : null, partner: null }]));
  const teamRows = (await db
    .prepare(
      `SELECT DISTINCT lp.id, lp.ladder_id, m.user_id, p.display_name FROM ladder_players lp
         JOIN team_members m ON m.team_id = lp.team_id AND m.status IN ('member', 'left', 'removed') LEFT JOIN participants p ON p.id = m.participant_id
        WHERE lp.team_id IS NOT NULL AND ${TEAM_MEMBER_FOR("m")}`
    )
    .all(...teamMemberArgs(userId))) as { id: number; ladder_id: number; user_id: number | null; display_name: string | null }[];
  for (const r of teamRows) {
    const before = mine.get(r.id);
    const forName = r.user_id === userId || (before && before.forName === null) ? null : before ? `${before.forName}, ${r.display_name ?? ""}` : (r.display_name ?? null);
    mine.set(r.id, { eventId: r.ladder_id, forName, partner: null });
  }
  // A pair's place partnered: the seasons played while partnering it.
  for (const p of await partnerHistory(userId, "ladder")) if (!mine.has(p.placeId)) mine.set(p.placeId, { eventId: p.eventId, forName: null, partner: p });
  if (mine.size === 0) return [];

  const ids = [...mine.keys()];
  const marks = ids.map(() => "?").join(", ");
  const seasons = (await db
    .prepare(
      `SELECT s.id, s.ladder_id, s.number, s.started_on, s.ended_on, s.final_ranks FROM ladder_seasons s
        WHERE s.ended_on IS NOT NULL AND s.final_ranks IS NOT NULL AND s.ladder_id IN (SELECT ladder_id FROM ladder_players WHERE id IN (${marks}))`
    )
    .all(...ids)) as { id: number; ladder_id: number; number: number; started_on: string; ended_on: string; final_ranks: string }[];
  if (seasons.length === 0) return [];
  // Who came off the ladder in a season (left, or taken off by the venue): that season's own log says so.
  const offIn = new Set(
    ((await db
      .prepare(`SELECT DISTINCT season_id, player_id FROM ladder_events WHERE kind IN ('leave', 'remove') AND season_id IN (${seasons.map(() => "?").join(", ")}) AND player_id IN (${marks})`)
      .all(...seasons.map((s) => s.id), ...ids)) as { season_id: number; player_id: number }[]).map((r) => `${r.season_id}-${r.player_id}`)
  );
  const decided = (await db
    .prepare(
      `SELECT id, season_id, challenger, challenged, winner FROM ladder_challenges
        WHERE status IN ('confirmed', 'walkover') AND winner IS NOT NULL AND season_id IN (${seasons.map(() => "?").join(", ")})`
    )
    .all(...seasons.map((s) => s.id))) as { id: number; season_id: number; challenger: number; challenged: number; winner: number }[];

  const out: PastCompetition[] = [];
  const ladders = new Map<number, Awaited<ReturnType<typeof ladderById>>>();
  for (const s of seasons) {
    if (!ladders.has(s.ladder_id)) ladders.set(s.ladder_id, await ladderById(s.ladder_id));
    const ladder = ladders.get(s.ladder_id);
    if (!ladder) continue;
    const ranks = JSON.parse(s.final_ranks) as { rank: number; playerId: number }[];
    for (const [playerId, p] of mine) {
      if (p.eventId !== s.ladder_id) continue;
      const ranked = ranks.find((r) => r.playerId === playerId);
      // On the final order, or came off during the season; a season before they joined or after they came off is not theirs.
      const cameOff = !ranked && offIn.has(`${s.id}-${playerId}`);
      if (!ranked && !cameOff) continue;
      const share = shareOf(
        p.partner,
        decided.filter((c) => c.season_id === s.id && (c.challenger === playerId || c.challenged === playerId))
      );
      if (!share || (p.partner && share.matches.length === 0)) continue;
      const sides: Side[] = share.matches.map((c) => ({ a: c.challenger, b: c.challenged, winner: c.winner, drawn: false }));
      out.push({
        key: `ladder-${s.ladder_id}-${s.number}-${playerId}`,
        kind: "ladder",
        event: ladder.name,
        sport: ladder.sport,
        venueName: ladder.venueName,
        startsOn: s.started_on,
        endsOn: s.ended_on,
        forName: p.forName,
        asPartner: p.partner !== null,
        season: s.number,
        outcome: !share.whole ? { kind: "played" } : ranked ? { kind: "place", place: ranked.rank, of: ranks.length } : { kind: "off_ladder" },
        record: recordOf(sides, playerId),
        link: `/ladders/${s.ladder_id}?season=${s.number}`,
      });
    }
  }
  return out;
}

/** Every competition this account, or somebody it acts for, played in that is over: the latest to end first. */
export async function pastCompetitions(userId: number): Promise<PastCompetition[]> {
  const all = [...(await pastTournaments(userId)), ...(await pastLeagueSeasons(userId)), ...(await pastLadderSeasons(userId)), ...(await pastTeamLeagues(userId))];
  return all.sort((a, b) => b.endsOn.localeCompare(a.endsOn) || b.startsOn.localeCompare(a.startsOn) || a.key.localeCompare(b.key));
}
