import { getDb } from "./db";
import type { ProgrammeActivity } from "./activity-report-math";

/** Aggregate programmes only. Class enrolment counts follow CLASS_SELECT
 * (store.ts): one confirmed booking per place. Test enrolments are excluded.
 * Scheduled capacity is the class's own, not the hosting facility's capacity.
 * Coaching hours are booked lesson duration, not coach availability or labour.
 */
export async function programmeActivity(venueId: number, from: string, to: string): Promise<ProgrammeActivity[]> {
  const db = getDb();
  const rows = (await db.prepare(
    `WITH sessions AS (
       SELECT cl.id, cl.sport, cl.status, cl.capacity FROM classes cl
        WHERE cl.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND cl.date BETWEEN ? AND ?
     ), enrolments AS (
       SELECT b.class_id, COUNT(*)::int AS places FROM bookings b
        WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND b.date BETWEEN ? AND ?
          AND b.class_id IN (SELECT id FROM sessions WHERE status = 'scheduled')
          AND b.status = 'confirmed' AND NOT b.test
        GROUP BY b.class_id
     )
     SELECT s.sport,
            COUNT(*) FILTER (WHERE s.status = 'scheduled')::int AS scheduled_classes,
            COUNT(*) FILTER (WHERE s.status = 'cancelled')::int AS cancelled_classes,
            COALESCE(SUM(s.capacity) FILTER (WHERE s.status = 'scheduled'), 0)::int AS offered_places,
            COALESCE(SUM(e.places) FILTER (WHERE s.status = 'scheduled'), 0)::int AS enrolled_places
       FROM sessions s LEFT JOIN enrolments e ON e.class_id = s.id
      GROUP BY s.sport`
  ).all(venueId, from, to, venueId, from, to)) as { sport: string; scheduled_classes: number; cancelled_classes: number; offered_places: number; enrolled_places: number }[];
  const lessons = (await db.prepare(
    `SELECT b.sport, COUNT(*)::int AS bookings, COALESCE(SUM(b.end_min - b.start_min), 0)::float / 60 AS hours
       FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND b.date BETWEEN ? AND ?
        AND b.coach_id IS NOT NULL AND b.class_id IS NULL AND b.status = 'confirmed' AND NOT b.test
      GROUP BY b.sport`
  ).all(venueId, from, to)) as { sport: string; bookings: number; hours: number }[];
  const groups = new Map<string, ProgrammeActivity>();
  const get = (sport: string) => {
    const row = groups.get(sport) ?? { sport, scheduledClasses: 0, cancelledClasses: 0, offeredPlaces: 0, enrolledPlaces: 0, coachedBookings: 0, coachedBookingHours: 0 };
    groups.set(sport, row);
    return row;
  };
  for (const r of rows) Object.assign(get(r.sport), { scheduledClasses: r.scheduled_classes, cancelledClasses: r.cancelled_classes, offeredPlaces: r.offered_places, enrolledPlaces: r.enrolled_places });
  for (const r of lessons) Object.assign(get(r.sport), { coachedBookings: r.bookings, coachedBookingHours: r.hours });
  return [...groups.values()].sort((a, b) => a.sport.localeCompare(b.sport));
}
