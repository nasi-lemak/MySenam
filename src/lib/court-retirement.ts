import { getDb, withTransaction } from "./db";
import { spacesOf } from "./claims";
import { courtCount, VENUE_CAPS } from "./limits";
import { courtZone, getCourt } from "./store";
import { currentTime, todayISO } from "./time";
import type { Court } from "./types";

/**
 * Retiring a court (ADR 0118, migration 0614; docs/features/venue-operations.md#retiring-a-court).
 *
 * A court is never deleted: its bookings, receipts, payments, reports and the activity log name it for as long as they
 * are kept. Retiring it takes it off sale from that moment instead: it leaves every list of courts (`getVenue`, the
 * booking grid, search, the staff schedule from that day, every court picker), and every path that books refuses it
 * (`COURT_RETIRED`), the database too (a trigger on claims). Staff see it in Courts & rates under *Retired*, with
 * *Bring back*, which puts it on sale again as it was.
 *
 * Nothing that customers or an event depend on is cancelled or moved for it. A court is retired only with none of it
 * left: a booking not yet over, a class session to come, a hold on its time (a waiting-list offer, an approval's, a
 * recruitment's, a proposed move), a tournament or team-league match on it, an event that uses it, a block for one, or a
 * link with another court. The refusal lists each, so the manager moves or cancels them through the existing paths first.
 * A block the venue put on it for itself (maintenance, say) is no reason to keep it, and stays where it was.
 */

/** Something on the court that keeps it from being retired. */
export interface RetirementBlocker {
  kind: "booking" | "class" | "hold" | "match" | "event" | "block" | "link";
  /** The booking's code; a class's, a match's or an event's name; the other court's name for a link. */
  label: string;
  /** Its date, at the venue (none for an event or a link). */
  date: string | null;
  /** When it starts, minutes of the day (none for an event or a link). */
  startMin: number | null;
}

/** How many of them are listed; the count says how many there are in all. */
const LISTED = 50;

/** What stands in the way of retiring a court now, soonest first; empty when it may be retired. */
export async function retirementBlockers(courtId: number): Promise<RetirementBlocker[]> {
  const db = getDb();
  const zone = await courtZone(courtId);
  const today = todayISO(zone);
  const nowMin = Math.floor(currentTime(zone) * 60);
  const out: RetirementBlocker[] = [];
  // Bookings not over yet (a weekly booking's weeks are each a booking), test bookings too: the manager clears those.
  const bookings = (await db
    .prepare(
      `SELECT code, date, start_min FROM bookings
        WHERE court_id = ? AND status = 'confirmed' AND (date > ? OR (date = ? AND end_min > ?))
        ORDER BY date, start_min LIMIT ${LISTED}`
    )
    .all(courtId, today, today, nowMin)) as { code: string; date: string; start_min: number }[];
  out.push(...bookings.map((b) => ({ kind: "booking" as const, label: b.code, date: b.date, startMin: b.start_min })));
  const classes = (await db
    .prepare(
      `SELECT name, date, start_min FROM classes
        WHERE court_id = ? AND status = 'scheduled' AND (date > ? OR (date = ? AND end_min > ?))
        ORDER BY date, start_min LIMIT ${LISTED}`
    )
    .all(courtId, today, today, nowMin)) as { name: string; date: string; start_min: number }[];
  out.push(...classes.map((c) => ({ kind: "class" as const, label: c.name, date: c.date, startMin: Number(c.start_min) })));
  // Time held for somebody while they answer or pay: what claims hold that is not a booking, a class or the venue's own.
  const holds = (await db
    .prepare(
      `SELECT kind, to_char(lower(during) AT TIME ZONE ?, 'YYYY-MM-DD') AS date,
              (EXTRACT(HOUR FROM lower(during) AT TIME ZONE ?) * 60 + EXTRACT(MINUTE FROM lower(during) AT TIME ZONE ?))::int AS start_min
         FROM claims
        WHERE court_id = ? AND active AND kind IN ('offer', 'approval', 'recruitment', 'move')
          AND upper(during) > now() AND (expires_at IS NULL OR expires_at > now())
        ORDER BY lower(during) LIMIT ${LISTED}`
    )
    .all(zone, zone, zone, courtId)) as { kind: string; date: string; start_min: number }[];
  out.push(...holds.map((h) => ({ kind: "hold" as const, label: h.kind, date: h.date, startMin: Number(h.start_min) })));
  // Matches drawn on it, and blocks an event put on it.
  const matches = (await db
    .prepare(
      `SELECT t.name AS name, m.date AS date, m.start_min AS start_min FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament_id
        WHERE m.court_id = ? AND m.status = 'scheduled' AND m.date >= ?
       UNION ALL
       SELECT l.name, f.date, f.start_min FROM team_fixtures f JOIN team_leagues l ON l.id = f.league_id
        WHERE f.court_id = ? AND f.status = 'scheduled' AND f.date >= ?
       ORDER BY 2, 3 LIMIT ${LISTED}`
    )
    .all(courtId, today, courtId, today)) as { name: string; date: string; start_min: number | null }[];
  out.push(...matches.map((m) => ({ kind: "match" as const, label: m.name, date: m.date, startMin: m.start_min === null ? null : Number(m.start_min) })));
  const blocks = (await db
    .prepare(
      `SELECT COALESCE(reason, '') AS reason, date, start_min FROM blocks
        WHERE court_id = ? AND (date > ? OR (date = ? AND end_min > ?))
          AND (tournament_id IS NOT NULL OR competition_id IS NOT NULL OR team_league_id IS NOT NULL
               OR team_fixture_id IS NOT NULL OR ladder_hold_id IS NOT NULL)
        ORDER BY date, start_min LIMIT ${LISTED}`
    )
    .all(courtId, today, today, nowMin)) as { reason: string; date: string; start_min: number }[];
  out.push(...blocks.map((b) => ({ kind: "block" as const, label: b.reason, date: b.date, startMin: b.start_min })));
  // Events still to run that may put a match on it: their court lists name it.
  const events = (await db
    .prepare(
      `SELECT t.name FROM tournament_courts tc JOIN tournaments t ON t.id = tc.tournament_id
        WHERE tc.court_id = ? AND t.status NOT IN ('finished', 'cancelled') AND t.ends_on >= ?
       UNION ALL
       SELECT c.name FROM competition_courts cc JOIN competitions c ON c.id = cc.competition_id
        WHERE cc.court_id = ? AND c.status = 'open' AND c.ends_on >= ?
       UNION ALL
       SELECT l.name FROM team_league_courts lc JOIN team_leagues l ON l.id = lc.league_id
        WHERE lc.court_id = ? AND l.status NOT IN ('finished', 'closed') AND l.ends_on >= ?
       UNION ALL
       SELECT d.name FROM ladder_courts dc JOIN ladders d ON d.id = dc.ladder_id
        WHERE dc.court_id = ? AND d.status = 'open'`
    )
    .all(courtId, today, courtId, today, courtId, today, courtId)) as { name: string }[];
  out.push(...events.map((e) => ({ kind: "event" as const, label: e.name, date: null, startMin: null })));
  // A court lying over or under another (lib/court-links.ts): booking one holds the other, so the link goes first.
  const links = (await db
    .prepare(
      `SELECT o.name FROM court_links l JOIN courts o ON o.id = CASE WHEN l.whole_id = ? THEN l.part_id ELSE l.whole_id END
        WHERE l.whole_id = ? OR l.part_id = ? ORDER BY o.id`
    )
    .all(courtId, courtId, courtId)) as { name: string }[];
  out.push(...links.map((l) => ({ kind: "link" as const, label: l.name, date: null, startMin: null })));
  return out;
}

export type RetireResult =
  | { ok: true; court: Court }
  | { ok: false; code: "COURT_NOT_FOUND" | "COURT_ALREADY_RETIRED"; error: string }
  | { ok: false; code: "COURT_IN_USE"; error: string; blockers: RetirementBlocker[] };

/**
 * Take a court off sale for good, with nothing on it that customers or an event depend on (`retirementBlockers`).
 * Under the locks a booking takes on the court's time (lib/claims.ts), so a booking being written now is seen here,
 * and one written after is refused by the database.
 */
export async function retireCourt(courtId: number): Promise<RetireResult> {
  return withTransaction(async () => {
    const db = getDb();
    const court = await getCourt(courtId);
    if (!court) return { ok: false, code: "COURT_NOT_FOUND", error: "Court not found." };
    if (court.retiredAt) return { ok: false, code: "COURT_ALREADY_RETIRED", error: `${court.name} is already retired.` };
    // The same advisory locks, in the same order, as a claim's writer takes (lib/claims.ts `lockAll`): spaces, then the court.
    for (const space of await spacesOf(courtId)) await db.prepare("SELECT pg_advisory_xact_lock(1, ?)").get(space);
    await db.prepare("SELECT pg_advisory_xact_lock(2, ?)").get(courtId);
    await db.prepare("SELECT id FROM courts WHERE id = ? FOR UPDATE").get(courtId);
    const blockers = await retirementBlockers(courtId);
    if (blockers.length > 0)
      return {
        ok: false,
        code: "COURT_IN_USE",
        error: `${court.name} still has ${blockers.length === LISTED ? `${LISTED} or more things` : blockers.length === 1 ? "1 thing" : `${blockers.length} things`} on it. Move or cancel them first.`,
        blockers,
      };
    await db.prepare("UPDATE courts SET retired_at = datetime('now') WHERE id = ?").run(courtId);
    return { ok: true, court: (await getCourt(courtId))! };
  });
}

export type BringBackResult =
  | { ok: true; court: Court }
  | { ok: false; code: "COURT_NOT_FOUND" | "COURT_NOT_RETIRED" | "COURT_CAP"; error: string };

/** Put a retired court on sale again, as it was. A venue's own staff bring back up to the courts it may have itself. */
export async function bringBackCourt(courtId: number, opts: { owner: boolean }): Promise<BringBackResult> {
  const court = await getCourt(courtId);
  if (!court) return { ok: false, code: "COURT_NOT_FOUND", error: "Court not found." };
  if (!court.retiredAt) return { ok: false, code: "COURT_NOT_RETIRED", error: `${court.name} is on sale.` };
  if (!opts.owner && (await courtCount(court.venueId)) + 1 > VENUE_CAPS.courts)
    return { ok: false, code: "COURT_CAP", error: `A venue can have up to ${VENUE_CAPS.courts} courts itself. Ask the platform to add more.` };
  await getDb().prepare("UPDATE courts SET retired_at = NULL WHERE id = ?").run(courtId);
  return { ok: true, court: (await getCourt(courtId))! };
}

/** A venue's retired courts, most recently retired first: for Courts & rates. */
export async function retiredCourts(venueId: number): Promise<Court[]> {
  const rows = (await getDb()
    .prepare("SELECT id FROM courts WHERE venue_id = ? AND retired_at IS NOT NULL ORDER BY retired_at DESC, id")
    .all(venueId)) as { id: number }[];
  const courts: Court[] = [];
  for (const r of rows) courts.push((await getCourt(r.id))!);
  return courts;
}
