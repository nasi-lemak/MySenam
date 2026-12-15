import { getDb } from "./db";

/**
 * What occupies a venue's courts besides its bookings, as a lights controller reads it (`GET /api/v1/occupancy`, and the
 * `occupancy.*` events of lib/webhooks.ts and lib/api-changes.ts): classes, blocks, outages and a competition's held court time,
 * read from the claims (db/migrations/0089; lib/claims.ts), so whatever holds a court, however it was written, is here.
 *
 * - **One occupancy for each thing that holds the court** (a class session, a block, an outage), however many spaces or pieces of
 *   time it claims: its court, the time it holds (`startsAt`, `endsAt`; an outage with no last day has no end), the operational time
 *   held around it (`bufferBeforeMinutes`, `bufferAfterMinutes`, and the whole as `occupiedFrom`, `occupiedUntil`), every piece in
 *   `spans`, its places on a shared facility, and its kind. A block a tournament, competition, team league or ladder holds is a
 *   `competition`.
 * - **Never who.** No class's title or instructor, no block's or outage's reason (staff type names into them), nobody enrolled:
 *   an occupancy says that the court is in use, when, and by what kind of thing. Enrolments in a class are bookings, with their
 *   own events.
 * - **Live claims only.** A waiting-list offer, a proposed move and an approval request's hold are not here: what they become, a
 *   booking, is. A ladder's hold not yet confirmed is, until it lapses.
 */

export type OccupancyKind = "class" | "block" | "outage" | "competition";
/** The claim kinds an occupancy is made of. */
export type SourceKind = "class" | "block" | "outage";

export interface OccupancySpan {
  startsAt: string;
  endsAt: string | null;
  occupiedFrom: string;
  occupiedUntil: string | null;
}

export interface Occupancy {
  /** `class-<id>`, `block-<id>` or `outage-<id>`: the same on every event about it. */
  ref: string;
  kind: OccupancyKind;
  status: "active" | "cancelled";
  courtId: number;
  courtName: string;
  /** The earliest moment it holds, and the latest (null: open-ended), as instants (UTC). */
  startsAt: string;
  endsAt: string | null;
  /** With the operational time held around it (setting up, cleaning). */
  occupiedFrom: string;
  occupiedUntil: string | null;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  /** Places held of a shared facility; null on a court that takes one booking at a time (held whole). */
  places: number | null;
  /** It holds the whole court or facility (every place). */
  wholeCourt: boolean;
  /** Each piece of time it holds, in order (most hold one). */
  spans: OccupancySpan[];
}

/** An occupancy as the sweep compares it: the item, the state compared, and when its first claim was made. */
export interface LiveOccupancy {
  key: { kind: SourceKind; sourceId: number };
  item: Occupancy;
  state: string;
  madeAt: number;
  startsMs: number;
  endsMs: number | null;
  /** Its first moment within the window asked about: what a page is ordered by. */
  firstInWindow: number;
}

const ms = (e: string) => `(extract(epoch FROM ${e}) * 1000)::float8`;
const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
const LIVE = "c.active AND (c.expires_at IS NULL OR c.expires_at > now()) AND c.kind IN ('class', 'block', 'outage')";
const SOURCE_ID = "COALESCE(c.class_id, c.block_id, c.outage_id)";

/**
 * Every live occupancy with any claim holding time in `[from, to)` at the venue (on one court where `courtId` is given), each read
 * whole: all its pieces, also those outside the window. Two queries whatever the number: which sources, then their claims.
 */
export async function occupanciesIn(
  venueId: number,
  window: { from: Date; to: Date },
  opts: { courtId?: number | null; courtIds?: number[] | null; limit?: number; after?: { first: string; kind: string; sourceId: number } | null } = {}
): Promise<{ items: LiveOccupancy[]; more: boolean }> {
  // A gateway's occupancy key with none of its courts left reads nothing, never the venue (ADR 0106).
  if (opts.courtIds && opts.courtIds.length === 0) return { items: [], more: false };
  const db = getDb();
  const where = [`c.venue_id = ?`, LIVE, `c.occupied && tstzrange(?::timestamptz, ?::timestamptz)`];
  const args: unknown[] = [venueId, window.from.toISOString(), window.to.toISOString()];
  if (opts.courtId) {
    where.push("c.court_id = ?");
    args.push(opts.courtId);
  }
  if (opts.courtIds) {
    where.push(`c.court_id IN (${opts.courtIds.map(() => "?").join(",")})`);
    args.push(...opts.courtIds);
  }
  const having = opts.after ? `HAVING (min(lower(c.during)), c.kind, ${SOURCE_ID}) > (?::timestamptz, ?, ?)` : "";
  if (opts.after) args.push(opts.after.first, opts.after.kind, opts.after.sourceId);
  const limit = opts.limit ?? 100_000;
  const sources = (await db
    .prepare(
      `SELECT c.kind, ${SOURCE_ID} AS sid, ${ms("min(lower(c.during))")} AS first
         FROM claims c WHERE ${where.join(" AND ")}
        GROUP BY c.kind, ${SOURCE_ID} ${having}
        ORDER BY min(lower(c.during)), 1, 2 LIMIT ?`
    )
    .all(...args, limit + 1)) as { kind: SourceKind; sid: number; first: number }[];
  const more = sources.length > limit;
  const page = sources.slice(0, limit);
  if (page.length === 0) return { items: [], more: false };
  const ids = (k: SourceKind) => page.filter((s) => s.kind === k).map((s) => Number(s.sid));
  const rows = (await db
    .prepare(
      `SELECT c.kind, ${SOURCE_ID} AS sid, c.court_id, co.name AS court_name, co.capacity,
              ${ms("lower(c.during)")} AS lo, ${ms("upper(c.during)")} AS hi, ${ms("lower(c.occupied)")} AS olo, ${ms("upper(c.occupied)")} AS ohi,
              max(c.buffer_before) AS bb, max(c.buffer_after) AS ba, max(c.places) AS places, ${ms("min(c.created_at)")} AS made,
              bool_or(bl.tournament_id IS NOT NULL OR bl.competition_id IS NOT NULL OR bl.team_league_id IS NOT NULL OR bl.team_fixture_id IS NOT NULL
                      OR bl.ladder_hold_id IS NOT NULL) AS competition
         FROM claims c JOIN courts co ON co.id = c.court_id LEFT JOIN blocks bl ON bl.id = c.block_id
        WHERE c.venue_id = ? AND ${LIVE} AND (c.class_id = ANY(?::int[]) OR c.block_id = ANY(?::int[]) OR c.outage_id = ANY(?::int[]))
        GROUP BY c.kind, ${SOURCE_ID}, c.court_id, co.name, co.capacity, lo, hi, olo, ohi`
    )
    .all(venueId, ids("class"), ids("block"), ids("outage"))) as {
    kind: SourceKind;
    sid: number;
    court_id: number;
    court_name: string;
    capacity: number;
    lo: number;
    hi: number | null;
    olo: number;
    ohi: number | null;
    bb: number;
    ba: number;
    places: number | null;
    made: number;
    competition: boolean | null;
  }[];
  const bySource = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = `${r.kind}:${r.sid}`;
    bySource.set(k, [...(bySource.get(k) ?? []), r]);
  }
  const items: LiveOccupancy[] = [];
  for (const s of page) {
    const mine = (bySource.get(`${s.kind}:${s.sid}`) ?? []).sort((a, b) => Number(a.lo) - Number(b.lo));
    if (mine.length === 0) continue;
    const num = (v: number | null) => (v === null ? null : Number(v));
    const first = mine[0];
    const open = mine.some((r) => r.hi === null);
    const hi = open ? null : Math.max(...mine.map((r) => Number(r.hi)));
    const ohi = mine.some((r) => r.ohi === null) ? null : Math.max(...mine.map((r) => Number(r.ohi)));
    const capacity = Number(first.capacity);
    const places = capacity === 1 ? null : Math.max(...mine.map((r) => Number(r.places ?? capacity)));
    const kind: OccupancyKind = s.kind === "block" && mine.some((r) => r.competition === true) ? "competition" : s.kind;
    const spans = mine.map((r) => ({ startsAt: iso(Number(r.lo))!, endsAt: iso(num(r.hi)), occupiedFrom: iso(Number(r.olo))!, occupiedUntil: iso(num(r.ohi)) }));
    const item: Occupancy = {
      ref: `${s.kind}-${s.sid}`,
      kind,
      status: "active",
      courtId: first.court_id,
      courtName: first.court_name,
      startsAt: spans[0].startsAt,
      endsAt: iso(hi),
      occupiedFrom: iso(Math.min(...mine.map((r) => Number(r.olo))))!,
      occupiedUntil: iso(ohi),
      bufferBeforeMinutes: Number(first.bb),
      bufferAfterMinutes: Number(first.ba),
      places,
      wholeCourt: places === null || places >= capacity,
      spans,
    };
    items.push({
      key: { kind: s.kind, sourceId: Number(s.sid) },
      item,
      state: JSON.stringify({ k: kind, c: item.courtId, s: mine.map((r) => [Number(r.lo), num(r.hi), Number(r.olo), num(r.ohi)]), b: [item.bufferBeforeMinutes, item.bufferAfterMinutes], p: places }),
      madeAt: Math.min(...mine.map((r) => Number(r.made))),
      startsMs: Number(first.lo),
      endsMs: hi,
      firstInWindow: Number(s.first),
    });
  }
  return { items, more };
}

/** Where a page of `GET /api/v1/occupancy` stopped, as an opaque string: the last item's first moment in the window, kind and id. */
export function occupancyCursor(o: LiveOccupancy): string {
  return Buffer.from(`${new Date(o.firstInWindow).toISOString()}|${o.key.kind}|${o.key.sourceId}`, "utf8").toString("base64url");
}

/** A cursor read back, or null for one this API did not give. */
export function readOccupancyCursor(raw: string): { first: string; kind: SourceKind; sourceId: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|(class|block|outage)\|(\d{1,12})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  return m && !Number.isNaN(Date.parse(m[1])) ? { first: m[1], kind: m[2] as SourceKind, sourceId: Number(m[3]) } : null;
}

/** The most occupancies one page holds, and how many when not asked, as for bookings. */
export const MAX_OCCUPANCY_PAGE = 1000;

/**
 * One page of the venue's occupancy between two instants, in the order of each one's first moment in the window, then kind and id;
 * `next` for the page after (null on the last). Read in two queries whatever the page's size.
 */
export async function occupancyPage(
  venueId: number,
  q: { from: Date; to: Date; courtId?: number | null; courtIds?: number[] | null; limit?: number; after?: string | null }
): Promise<{ occupancy: Occupancy[]; next: string | null }> {
  const limit = Math.max(1, Math.min(MAX_OCCUPANCY_PAGE, Math.floor(q.limit ?? MAX_OCCUPANCY_PAGE)));
  const after = q.after ? readOccupancyCursor(q.after) : null;
  const { items, more } = await occupanciesIn(venueId, { from: q.from, to: q.to }, { courtId: q.courtId ?? null, courtIds: q.courtIds ?? null, limit, after });
  const last = items[items.length - 1];
  return { occupancy: items.map((o) => o.item), next: more && last ? occupancyCursor(last) : null };
}
