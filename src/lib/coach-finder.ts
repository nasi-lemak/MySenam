import { isKnownActivity } from "./activity-registry";
import { getDb } from "./db";
import { distanceM } from "./geo";
import { listRule } from "./listing";
import type { Sport } from "./types";

/**
 * Coaching across venues, for the *Classes and coaching* page (DSC-24; docs/features/programmes.md#finding-coaching):
 * the coaches venues already show on their own pages (`listCoaches`, *🎓 Coaching*), and only what those pages show of
 * them: a name, the line about them, what they coach and their fee for an hour, with the venue. Never a coach's own
 * private link, their hours, time off or anything else the venue keeps. At venues in public lists only (`listRule`, as
 * the classes page), or a storefront's own. One query, bounded, in a fixed order: nothing ranked.
 */

/** The most coaches one answer lists. */
export const MOST_COACHES = 60;
/** The most read before the activity and area are applied, so each can be counted with the others. */
const MOST_READ = 500;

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
}

interface Row {
  id: number;
  name: string;
  bio: string | null;
  sports: string;
  rate: number | string;
  venue_id: number;
  venue_name: string;
  venue_area: string | null;
  venue_lat: number | null;
  venue_lng: number | null;
  lesson_coach_choice: string;
}

/**
 * The active coaches at venues customers may find (a storefront's own, `venueIds`), near a place where asked, nearest
 * first, else by venue and name. With a day, only those taking lessons on that weekday and not off that day: what the
 * coach's own booking page would offer times for, said no further.
 */
export async function publicCoaches(filter: { venueIds?: number[]; near?: { lat: number; lng: number; km: number }; date?: string } = {}): Promise<PublicCoach[]> {
  if (filter.venueIds && filter.venueIds.length === 0) return [];
  const clauses = ["co.active = 1", listRule(filter.venueIds)];
  const params: (string | number)[] = [];
  if (filter.venueIds) {
    clauses.push(`v.id IN (${filter.venueIds.map(() => "?").join(",")})`);
    params.push(...filter.venueIds);
  }
  if (filter.near) {
    const dLat = filter.near.km / 111;
    const dLng = filter.near.km / (111 * Math.max(Math.cos((filter.near.lat * Math.PI) / 180), 0.01));
    clauses.push("v.lat BETWEEN ? AND ? AND v.lng BETWEEN ? AND ?");
    params.push(filter.near.lat - dLat, filter.near.lat + dLat, filter.near.lng - dLng, filter.near.lng + dLng);
  }
  if (filter.date) {
    clauses.push("EXISTS (SELECT 1 FROM coach_hours h WHERE h.coach_id = co.id AND h.weekday = ?)");
    clauses.push("NOT EXISTS (SELECT 1 FROM coach_time_off o WHERE o.coach_id = co.id AND o.from_date <= ? AND o.until_date >= ?)");
    params.push(new Date(`${filter.date}T00:00:00Z`).getUTCDay(), filter.date, filter.date);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT co.id, co.name, co.bio, co.sports, co.rate, v.id AS venue_id, v.name AS venue_name, v.area AS venue_area,
              v.lat AS venue_lat, v.lng AS venue_lng, v.lesson_coach_choice
         FROM coaches co JOIN venues v ON v.id = co.venue_id
        WHERE ${clauses.join(" AND ")}
        ORDER BY v.name, co.name, co.id
        LIMIT ${MOST_READ}`
    )
    .all(...params)) as Row[];
  const out: PublicCoach[] = [];
  for (const r of rows) {
    const sports = r.sports.split(",").filter((s): s is Sport => isKnownActivity(s));
    if (sports.length === 0) continue;
    const coach: PublicCoach = {
      id: r.id,
      name: r.name,
      bio: r.bio,
      sports,
      rate: Number(r.rate),
      venueId: r.venue_id,
      venueName: r.venue_name,
      venueArea: r.venue_area ?? "",
      venueAssigns: r.lesson_coach_choice === "venue",
    };
    if (filter.near) {
      if (r.venue_lat == null || r.venue_lng == null) continue;
      const km = Math.round(distanceM(filter.near, { lat: r.venue_lat, lng: r.venue_lng }) / 100) / 10;
      if (km > filter.near.km) continue;
      coach.distanceKm = km;
    }
    out.push(coach);
  }
  if (filter.near) out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.venueName.localeCompare(b.venueName) || a.id - b.id);
  return out;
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
