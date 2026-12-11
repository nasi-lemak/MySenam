import { allActivities } from "./activity-registry";
import { teachingOf, type CoachTeaching } from "./coach-teaching";
import { hasTeaching } from "./coach-teaching-shared";
import { getDb } from "./db";
import { activityPrices, type ActivityPrice } from "./activity-prices";
import { listRule } from "./listing";
import { courtsOfVenues } from "./store";
import type { Sport } from "./types";

/**
 * Coaching across venues, for the *Classes and coaching* page (DSC-24; docs/features/programmes.md#finding-coaching):
 * the coaches venues already show on their own pages (`listCoaches`, *🎓 Coaching*), and only what those pages show of
 * them: a name, the line about them, what they coach and their fee for an hour, with the venue, and what the venue says
 * they prefer to teach where it says so (lib/coach-teaching.ts). Never a coach's own private link, contact details,
 * hours, time off or anything else the venue keeps. At venues in public lists only (`listRule`, as the classes page), or
 * a storefront's own. Nothing ranked.
 *
 * Every choice is applied in the database before a page is taken (B147): which coaches are in reach (active, at a
 * venue customers may find, near a place within the distance, taking lessons on the day), then the activity and the
 * area; the page is cut from what matches, in a fixed order with the coach's id last, so paging never skips or repeats
 * one. How many match, and how many each activity and area has, are counted there too. Five reads (the page, the counts,
 * what the page's coaches teach, lib/coach-teaching.ts, and the page's venues' courts, for the court's starting price),
 * however many coaches.
 */

/** The most coaches one answer lists. */
export const MOST_COACHES = 60;

export interface PublicCoach {
  id: number;
  name: string;
  bio: string | null;
  sports: Sport[];
  /** Their fee for an hour, on top of the court's price. */
  rate: number;
  venueId: number;
  venueName: string;
  venueArea: string;
  /** How far, when asked near a place. */
  distanceKm?: number;
  /** The venue assigns the coach (lib/lesson-coaches.ts): a lesson is booked for an activity, not with a coach by name. */
  venueAssigns: boolean;
  /** What the venue says they prefer to teach, where it said anything (B142): shown, never a condition of booking. */
  teaching?: CoachTeaching;
  /**
   * The court or space a lesson is on, at the venue's lowest configured rate for the activity (the one chosen, else the
   * coach's first), as a venue card says it (lib/activity-prices.ts, B148); absent where the venue books none for it.
   */
  court?: Pick<ActivityPrice, "sport" | "from" | "varies" | "unit" | "noun">;
}

export interface CoachFilter {
  /** A storefront's own venues. */
  venueIds?: number[];
  near?: { lat: number; lng: number; km: number };
  /** Those taking lessons on that weekday and not off that day. */
  date?: string;
  sport?: string | null;
  /** The venue's area, as it is written; not asked near a place. */
  area?: string | null;
}

export interface CoachPage {
  coaches: PublicCoach[];
  /** How many coaches match every choice. */
  total: number;
  /** Where the next page starts (`from`), or null where none is left. */
  next: number | null;
  /** Each activity coached, with how many coaches have it with the other choices applied (the area, not the activity). */
  sports: { sport: Sport; count: number }[];
  /** Each area, with how many coaches it has with the activity applied; none near a place. */
  areas: { area: string; count: number }[];
}

interface Row {
  id: number;
  name: string;
  bio: string | null;
  sports: string[];
  rate: number | string;
  venue_id: number;
  venue_name: string;
  venue_area: string;
  distance_km: number | string | null;
  lesson_coach_choice: string;
}

/**
 * Kilometres from a point to venue `v` along the ground, to the tenth, as `distanceM` (lib/geo.ts) works it out and the
 * card shows it: the haversine in whole metres, then tenths of a kilometre, each rounded half up.
 */
function distanceKmSql(near: { lat: number; lng: number }): { sql: string; params: number[] } {
  return {
    sql: `(floor(floor(2 * 6371000 * asin(LEAST(1.0, sqrt(
            power(sin(radians(v.lat - ?) / 2), 2)
            + cos(radians(?)) * cos(radians(v.lat)) * power(sin(radians(v.lng - ?) / 2), 2)))) + 0.5) / 100 + 0.5) / 10)`,
    params: [near.lat, near.lat, near.lng],
  };
}

/**
 * The coaches in reach (`filter` without the activity and area), as a CTE `reach` with the activities each coaches
 * that this install knows, in the order the venue gave them; a coach with none known is not listed.
 */
function reachSql(filter: CoachFilter): { sql: string; params: unknown[] } {
  const clauses = ["co.active = 1", listRule(filter.venueIds)];
  const where: unknown[] = [];
  if (filter.venueIds) {
    clauses.push(`v.id IN (${filter.venueIds.map(() => "?").join(",")})`);
    where.push(...filter.venueIds);
  }
  let distance = "NULL::float8";
  const distanceParams: unknown[] = [];
  if (filter.near) {
    const near = filter.near;
    const dLat = near.km / 111;
    const dLng = near.km / (111 * Math.max(Math.cos((near.lat * Math.PI) / 180), 0.01));
    // A box an index can answer, then the distance itself, as the card shows it.
    clauses.push("v.lat BETWEEN ? AND ? AND v.lng BETWEEN ? AND ?");
    where.push(near.lat - dLat, near.lat + dLat, near.lng - dLng, near.lng + dLng);
    const d = distanceKmSql(near);
    clauses.push(`${d.sql} <= ?`);
    where.push(...d.params, near.km);
    distance = d.sql;
    distanceParams.push(...d.params);
  }
  if (filter.date) {
    clauses.push("EXISTS (SELECT 1 FROM coach_hours h WHERE h.coach_id = co.id AND h.weekday = ?)");
    clauses.push("NOT EXISTS (SELECT 1 FROM coach_time_off o WHERE o.coach_id = co.id AND o.from_date <= ? AND o.until_date >= ?)");
    where.push(new Date(`${filter.date}T00:00:00Z`).getUTCDay(), filter.date, filter.date);
  }
  return {
    sql: `WITH reach AS (
            SELECT co.id, co.name, co.bio, co.rate, v.id AS venue_id, v.name AS venue_name, COALESCE(v.area, '') AS venue_area,
                   v.lesson_coach_choice, ${distance} AS distance_km,
                   ARRAY(SELECT s FROM unnest(string_to_array(co.sports, ',')) WITH ORDINALITY AS x(s, i)
                          WHERE s = ANY(?::text[]) ORDER BY i) AS sports
              FROM coaches co JOIN venues v ON v.id = co.venue_id
             WHERE ${clauses.join(" AND ")}
          ), found AS (SELECT * FROM reach WHERE cardinality(sports) > 0)`,
    params: [...distanceParams, allActivities().map((a) => a.key), ...where],
  };
}

/**
 * One page of the coaches customers may find (a storefront's own, `venueIds`) for the choices given, from `from` on:
 * near a place, nearest first, else by venue and name, the coach's id last. With how many match, and how many each
 * activity and area has with the other choices applied, so the page offers only choices that lead somewhere.
 */
export async function findCoaches(filter: CoachFilter = {}, from = 0, size = MOST_COACHES): Promise<CoachPage> {
  if (filter.venueIds && filter.venueIds.length === 0) return { coaches: [], total: 0, next: null, sports: [], areas: [] };
  const reach = reachSql(filter);
  const area = filter.near ? null : (filter.area ?? null);
  const ofSport = filter.sport ? { sql: "? = ANY(sports)", params: [filter.sport] } : { sql: "TRUE", params: [] };
  const inArea = area !== null ? { sql: "venue_area = ?", params: [area] } : { sql: "TRUE", params: [] };
  const db = getDb();
  const rows = (await db
    .prepare(
      `${reach.sql}
       SELECT * FROM found WHERE ${ofSport.sql} AND ${inArea.sql}
        ORDER BY ${filter.near ? "distance_km, venue_name, id" : "venue_name, name, id"}
        LIMIT ? OFFSET ?`
    )
    .all(...reach.params, ...ofSport.params, ...inArea.params, size, from)) as Row[];
  // Counted over everything in reach, not the page: the total with every choice, each activity with the area chosen,
  // each area with the activity chosen (a coach counted once however their activities are written).
  const counts = (await db
    .prepare(
      `${reach.sql}
       SELECT 'total' AS kind, '' AS value, COUNT(*)::int AS n FROM found WHERE ${ofSport.sql} AND ${inArea.sql}
       UNION ALL
       SELECT 'sport', s, COUNT(DISTINCT id)::int FROM found, unnest(sports) AS s WHERE ${inArea.sql} GROUP BY s
       ${filter.near ? "" : `UNION ALL SELECT 'area', venue_area, COUNT(*)::int FROM found WHERE ${ofSport.sql} AND venue_area <> '' GROUP BY venue_area`}`
    )
    .all(...reach.params, ...ofSport.params, ...inArea.params, ...inArea.params, ...(filter.near ? [] : ofSport.params))) as { kind: string; value: string; n: number }[];
  const total = counts.find((c) => c.kind === "total")?.n ?? 0;
  const facet = (kind: string) =>
    counts
      .filter((c) => c.kind === kind)
      .map((c) => ({ value: c.value, count: Number(c.n) }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  const teaching = await teachingOf(rows.map((r) => r.id));
  // The page's venues' courts in one read, priced as each venue's card prices them (B148).
  const courts = await courtsOfVenues([...new Set(rows.map((r) => r.venue_id))]);
  const prices = new Map<number, ActivityPrice[]>();
  const pricesAt = (venueId: number) => {
    if (!prices.has(venueId)) prices.set(venueId, activityPrices(courts.filter((c) => c.venueId === venueId)));
    return prices.get(venueId)!;
  };
  const coaches = rows.map((r): PublicCoach => {
    const coach: PublicCoach = {
      id: r.id,
      name: r.name,
      bio: r.bio,
      sports: r.sports as Sport[],
      rate: Number(r.rate),
      venueId: r.venue_id,
      venueName: r.venue_name,
      venueArea: r.venue_area,
      venueAssigns: r.lesson_coach_choice === "venue",
    };
    if (filter.near && r.distance_km !== null) coach.distanceKm = Number(r.distance_km);
    const said = teaching.get(r.id);
    const kept = said && { ...said, activities: said.activities.filter((a) => coach.sports.includes(a.sport)) };
    if (hasTeaching(kept)) coach.teaching = kept;
    const lessonSport = filter.sport && coach.sports.includes(filter.sport as Sport) ? filter.sport : coach.sports[0];
    const price = pricesAt(r.venue_id).find((p) => p.sport === lessonSport);
    if (price) coach.court = { sport: price.sport, from: price.from, varies: price.varies, unit: price.unit, noun: price.noun };
    return coach;
  });
  return {
    coaches,
    total: Number(total),
    next: from + size < total ? from + size : null,
    sports: facet("sport").map(({ value, count }) => ({ sport: value as Sport, count })),
    areas: facet("area").map(({ value, count }) => ({ area: value, count })),
  };
}

/**
 * Whether customers here have any coach to find (a storefront's, `venueIds`): with no class coming up either, the
 * navigation still offers *Classes* while coaching is there (ADR 0095).
 */
export async function hasPublicCoaching(venueIds?: number[]): Promise<boolean> {
  if (venueIds && venueIds.length === 0) return false;
  const row = await getDb()
    .prepare(
      `SELECT 1 AS one FROM coaches co JOIN venues v ON v.id = co.venue_id
        WHERE co.active = 1 AND ${listRule(venueIds)}${venueIds ? ` AND v.id IN (${venueIds.map(() => "?").join(",")})` : ""}
        LIMIT 1`
    )
    .get(...(venueIds ?? []));
  return row !== undefined && row !== null;
}
