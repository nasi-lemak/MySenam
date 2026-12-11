import { getDb } from "./db";
import { venueZoneOf } from "./zones";
import { todayISO } from "./time";
import { GUARDIAN_AGE, ageOn, type TournamentDetail } from "./tournaments";
import { shortAdultName, shortName } from "./short-name";

/**
 * How a person or a pair appears on a public surface: the one rule behind every public tournament page and payload, the live
 * page, box leagues, ladders, counted events and the notices that name an entrant to another family
 * (docs/architecture/privacy.md#minors-names-on-public-pages).
 *
 * A **declared minor** is shown by first name and the initial of the next word that is not a particle ("Aina L."), each of a pair by the same rule, so a
 * partner's full name never stands beside a child's short one (a pair is often family); where there is no such word, the first
 * character alone ("李.", "A."), never the name whole (`shortName`, lib/short-name.ts). Declared, never verified: a guardian's agreement recorded at entry, a participant a guardian manages
 * (ADR 0022/0023), or a date of birth under 18 on the event's first day (today, for a list of people with no event). A team is
 * shown by its team name, its members never. An adult is shown as entered. The one exception is a guardian's authorisation of the
 * child's full name (lib/public-name-consents.ts), which this file only reads, live, on every call: nothing is cached.
 *
 * Staff and guardian views do not come through here: the organiser's tabs, the official's page, check-in, a guardian's own pages
 * and emails to a guardian about their own child keep the full names they need. A public function takes the public audience (this
 * file); a staff function never calls it.
 */

// The short form itself, and the particles it skips, are pure (lib/short-name.ts), so the guardian's page can show it too.
export { NAME_PARTICLES, shortName } from "./short-name";

/** What is declared about an entry, entrant, league or ladder player: the entrant's word, never verified. */
export interface Declared {
  /** A guardian's agreement was recorded when they entered. */
  guardian?: boolean;
  /** A participant a guardian manages is the entrant. */
  participantId?: number | null;
  birthDate?: string | null;
  partnerBirthDate?: string | null;
  /** A pair's partner is a child their guardian accepted for, with the guardian's account (lib/entry-partners.ts). */
  childPartner?: boolean;
}

const young = (born: string | null | undefined, on: string): boolean => !!born && ageOn(born, on) < GUARDIAN_AGE;

/** Whether somebody (or either of a pair) is, as declared, a minor on this day. */
export function isDeclaredMinor(d: Declared, on: string): boolean {
  return d.guardian === true || (d.participantId !== null && d.participantId !== undefined) || d.childPartner === true || young(d.birthDate, on) || young(d.partnerBirthDate, on);
}

export interface PublicContext {
  /** The day ages are measured on: an event's first day, or today. */
  on: string;
  /** Everybody short, as an organiser may choose for the live page and the public page. */
  everybodyShort?: boolean;
  /** Participants whose guardian has authorised their full name here, now (`authorisedParticipants`). */
  authorised?: ReadonlySet<number>;
}

/**
 * The name as the public sees it. `team`: shown as it is. The exception applies only to the participant a guardian answers for,
 * and never where the partner of a pair is a declared minor too (no guardian of theirs has said yes), nor where the organiser
 * set everybody to short names.
 */
export function publicName(e: Declared & { name: string; team?: boolean }, ctx: PublicContext): string {
  if (e.team) return e.name;
  const minor = isDeclaredMinor(e, ctx.on);
  if (ctx.everybodyShort) return minor ? shortName(e.name) : shortAdultName(e.name);
  if (!minor) return e.name;
  if (e.participantId != null && ctx.authorised?.has(e.participantId) && !young(e.partnerBirthDate, ctx.on) && e.childPartner !== true) return e.name;
  return shortName(e.name);
}

export type EventKind = "tournament" | "league" | "ladder";

/**
 * Which of these participants have a live authorisation for this event, read now: not withdrawn, not past its date, the event (or
 * the league's or ladder's season it was given for) not over, and the account that gave it still managing the participant. An
 * event's authorisation covers that event only; a venue's every competitive entry at the venue.
 */
export async function authorisedParticipants(ev: { kind: EventKind; id: number; venueId: number }, participantIds: (number | null | undefined)[]): Promise<Set<number>> {
  return (await authorisedParticipantsOf([{ ...ev, participantIds }])).get(eventKey(ev))!;
}

/** The key of an event in `authorisedParticipantsOf`'s answer. */
export const eventKey = (ev: { kind: EventKind; id: number }) => `${ev.kind}-${ev.id}`;

/**
 * `authorisedParticipants` for any number of events at once, by `eventKey`, in two queries however many (the other sides of
 * *Your matches*, lib/my-matches.ts, in every competition the account plays in): the same rule, read in one statement.
 */
export async function authorisedParticipantsOf(events: { kind: EventKind; id: number; venueId: number; participantIds: (number | null | undefined)[] }[]): Promise<Map<string, Set<number>>> {
  const asked = events.map((ev) => ({ ev, ids: new Set(ev.participantIds.filter((p): p is number => typeof p === "number")) }));
  const out = new Map(asked.map(({ ev }) => [eventKey(ev), new Set<number>()]));
  const wanted = asked.filter((a) => a.ids.size > 0);
  if (wanted.length === 0) return out;
  const db = getDb();
  const ids = [...new Set(wanted.flatMap((a) => [...a.ids]))];
  const venueIds = [...new Set(wanted.map((a) => a.ev.venueId))];
  const venues = (await db.prepare(`SELECT id, time_zone, lat, lng FROM venues WHERE id IN (${venueIds.map(() => "?").join(",")})`).all(...venueIds)) as {
    id: number;
    time_zone: string | null;
    lat: number | null;
    lng: number | null;
  }[];
  const zones = new Map(venues.map((v) => [Number(v.id), venueZoneOf(v)]));
  // Each event's own: its kind and id, and that it is not over (a tournament by the day at its venue).
  const live = wanted.map(({ ev }) =>
    ev.kind === "tournament"
      ? { sql: "(c.event_kind = ? AND c.event_id = ? AND EXISTS (SELECT 1 FROM tournaments x WHERE x.id = c.event_id AND x.ends_on >= ?))", args: [ev.kind, ev.id, todayISO(zones.get(Number(ev.venueId)))] }
      : ev.kind === "league"
        ? { sql: "(c.event_kind = ? AND c.event_id = ? AND EXISTS (SELECT 1 FROM league_seasons s WHERE s.id = c.season_id AND s.status <> 'finished'))", args: [ev.kind, ev.id] }
        : { sql: "(c.event_kind = ? AND c.event_id = ? AND EXISTS (SELECT 1 FROM ladder_seasons s WHERE s.id = c.season_id AND s.ended_on IS NULL))", args: [ev.kind, ev.id] }
  );
  const rows = (await db
    .prepare(
      `SELECT DISTINCT c.participant_id, c.venue_id, c.scope, c.event_kind, c.event_id FROM public_name_consents c
        WHERE c.participant_id IN (${ids.map(() => "?").join(",")}) AND c.venue_id IN (${venueIds.map(() => "?").join(",")}) AND c.revoked_at IS NULL AND c.expires_at > now()
          AND EXISTS (SELECT 1 FROM participant_guardians g WHERE g.participant_id = c.participant_id AND g.user_id = c.granted_by_user_id
                       AND g.revoked_at IS NULL AND g.suspended_at IS NULL AND g.archived_at IS NULL)
          AND (c.scope = 'venue' OR (c.scope = 'event' AND (${live.map((l) => l.sql).join(" OR ")})))`
    )
    .all(...ids, ...venueIds, ...live.flatMap((l) => l.args))) as { participant_id: number; venue_id: number; scope: "venue" | "event"; event_kind: EventKind | null; event_id: number | null }[];
  for (const { ev, ids: of } of wanted) {
    const set = out.get(eventKey(ev))!;
    for (const r of rows)
      if (of.has(Number(r.participant_id)) && Number(r.venue_id) === Number(ev.venueId) && (r.scope === "venue" || (r.event_kind === ev.kind && Number(r.event_id) === Number(ev.id)))) set.add(Number(r.participant_id));
  }
  return out;
}

/**
 * Whether an entry is on the public record: in, or out after the draw (its matches and results stay part of the event's record,
 * named by the rule). An entry withdrawn before the draw, or still waiting for a place, is nobody's business but the entrant's
 * and the organiser's: the public list leaves it out. `drawn`: the entry is in one of the event's matches.
 */
function onThePublicRecord(e: { status: string; outStage: string | null | undefined }, drawn: boolean): boolean {
  if (e.status === "entered") return true;
  if (e.status !== "withdrawn") return false;
  return e.outStage === "groups" || e.outStage === "knockout" || drawn;
}

/** What is declared about a tournament entry, as stored. */
interface DeclaredEntry {
  id: number;
  tournament_id: number;
  guardian_name: string | null;
  participant_id: number | null;
  birth_date: string | null;
  partner_birth_date: string | null;
}

/** The tournament an entry's name is shown in: whose day ages are measured on, whose setting shortens everybody, whose authorisations count. */
type NamingTournament = Pick<TournamentDetail, "id" | "venueId" | "startsOn" | "liveNames" | "entryKind">;

/**
 * The one rule for a tournament entry's public name, for entries of one tournament or several: each named in its own
 * tournament's context, in two queries however many (a pair's child partner, then the guardians' authorisations).
 */
async function entryNamer(rows: DeclaredEntry[], tournaments: ReadonlyMap<number, NamingTournament>, opts: { everybody?: boolean }): Promise<(e: { id: number; name: string }, tournamentId: number) => string> {
  const declared = new Map(rows.map((r) => [r.id, r]));
  const childPartners = await (await import("./entry-partners")).entriesWithChildPartner(rows.map((r) => r.id));
  const authorised = await authorisedParticipantsOf(
    [...tournaments.values()].map((t) => ({ kind: "tournament" as const, id: t.id, venueId: t.venueId, participantIds: rows.filter((r) => r.tournament_id === t.id).map((r) => r.participant_id) }))
  );
  return (e, tournamentId) => {
    const t = tournaments.get(tournamentId)!;
    const r = declared.get(e.id);
    const ctx: PublicContext = { on: t.startsOn, everybodyShort: opts.everybody ?? t.liveNames === "short", authorised: authorised.get(eventKey({ kind: "tournament", id: t.id })) };
    return publicName(
      { name: e.name, team: t.entryKind === "team", guardian: !!r?.guardian_name, participantId: r?.participant_id ?? null, birthDate: r?.birth_date ?? null, partnerBirthDate: r?.partner_birth_date ?? null, childPartner: childPartners.has(e.id) },
      ctx
    );
  };
}

/**
 * A tournament's detail for the public audience: every entry on the public record (`onThePublicRecord`), named by the rule, in
 * every format (knockout, groups, Swiss, double elimination, performance and counted events alike). `everybody` overrides the
 * tournament's own choice: a notice to another family shortens a declared minor only (the live page's own setting is for the live
 * page and the public page).
 */
export async function namedForThePublic(d: TournamentDetail, opts: { everybody?: boolean } = {}): Promise<TournamentDetail> {
  const rows = (await getDb()
    .prepare("SELECT id, tournament_id, guardian_name, participant_id, birth_date, partner_birth_date FROM tournament_entries WHERE tournament_id = ?")
    .all(d.id)) as DeclaredEntry[];
  const nameOf = await entryNamer(rows, new Map([[d.id, d]]), opts);
  const drawn = new Set(d.matches.flatMap((m) => [m.a, m.b]).filter((id): id is number => id !== null));
  return {
    ...d,
    entries: d.entries
      .filter((e) => onThePublicRecord({ status: e.status, outStage: e.out?.stage }, drawn.has(e.id)))
      .map((e) => {
        const name = nameOf(e, d.id);
        return name === e.name ? e : { ...e, name };
      }),
  };
}

/**
 * The names the public sees for these tournament entries, of any number of tournaments, read together (four queries however
 * many): each as `namedForThePublic` names it in its own tournament, with `everybody` as there, and an entry not on the public
 * record left out. *Your matches* names the other side of each match with it (lib/my-matches.ts).
 */
export async function publicEntryNames(entryIds: number[], tournaments: ReadonlyMap<number, NamingTournament>, opts: { everybody?: boolean } = {}): Promise<Map<number, string>> {
  const ids = [...new Set(entryIds)];
  if (ids.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(
      `SELECT e.id, e.tournament_id, e.name, e.status, e.out_stage, e.guardian_name, e.participant_id, e.birth_date, e.partner_birth_date,
              EXISTS (SELECT 1 FROM tournament_matches m WHERE m.tournament_id = e.tournament_id AND (m.entry_a = e.id OR m.entry_b = e.id)) AS drawn
         FROM tournament_entries e WHERE e.id IN (${ids.map(() => "?").join(",")})`
    )
    .all(...ids)) as (DeclaredEntry & { name: string; status: string; out_stage: string | null; drawn: boolean })[];
  const shown = rows.filter((r) => tournaments.has(r.tournament_id) && onThePublicRecord({ status: r.status, outStage: r.status === "withdrawn" ? r.out_stage : null }, r.drawn === true));
  const nameOf = await entryNamer(shown, tournaments, opts);
  return new Map(shown.map((r) => [r.id, nameOf(r, r.tournament_id)]));
}

/** A public tournament answer's entry: what the public page reads, never whether or what an entrant paid. */
export type PublicEntry = Omit<TournamentDetail["entries"][number], "paid" | "fee">;

/**
 * The public answer of a tournament (`GET /api/tournaments/:id`): `namedForThePublic`, with each entry's paid status and fee left
 * out (the entrant's own entry, and those they made for people they act for, carry theirs in `mine` and `managed`).
 */
export async function tournamentForThePublic(d: TournamentDetail): Promise<Omit<TournamentDetail, "entries"> & { entries: PublicEntry[] }> {
  const named = await namedForThePublic(d);
  return { ...named, entries: named.entries.map(({ paid: _paid, fee: _fee, ...e }) => e) };
}
