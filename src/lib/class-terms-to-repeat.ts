import { getDb } from "./db";
import { addDays } from "./time";
import { nextTerm, type NextTerm, type TermSession } from "./class-schedule";
import type { ClassDetails } from "./class-details-shared";

/**
 * The class series a manager may want to run again (docs/features/programmes.md#classes): server-side, apart
 * from lib/class-schedule.ts, which the dashboard's form uses too.
 */

/** How long after its last session a term is still offered to be repeated. */
export const REPEAT_TERM_DAYS = 56;

/** A series at a venue that is running or ended lately, and the term after it as the form is filled for it. */
export interface TermToRepeat {
  seriesCode: string;
  name: string;
  lastDate: string;
  next: NextTerm;
}

/**
 * The venue's class series still running, or ended within `REPEAT_TERM_DAYS` of `today`, each with its next term
 * (`nextTerm`): what "Repeat for next term" fills the form with. Nothing is scheduled until the manager confirms it.
 */
export async function termsToRepeat(venueId: number, today: string): Promise<TermToRepeat[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT cl.series_code, cl.court_id, cl.name, cl.instructor, cl.coach_id, cl.date, cl.start_min, cl.end_min, cl.capacity,
              cl.price::float AS price, cl.who, cl.term_off_percent, cl.status,
              cl.level, cl.age_min, cl.age_max, cl.description, cl.equipment, cl.equipment_note
         FROM classes cl
        WHERE cl.series_code IN (
                SELECT s.series_code FROM classes s JOIN courts c ON c.id = s.court_id
                 WHERE c.venue_id = ? AND s.series_code IS NOT NULL
                 GROUP BY s.series_code HAVING MAX(s.date) >= ?)
        ORDER BY cl.series_code, cl.date, cl.start_min`
    )
    .all(venueId, addDays(today, -REPEAT_TERM_DAYS))) as {
    series_code: string;
    court_id: number;
    name: string;
    instructor: string;
    coach_id: number | null;
    date: string;
    start_min: number;
    end_min: number;
    capacity: number;
    price: number;
    who: TermSession["who"];
    term_off_percent: number | null;
    status: TermSession["status"];
    level: ClassDetails["level"];
    age_min: number | null;
    age_max: number | null;
    description: string | null;
    equipment: ClassDetails["equipment"];
    equipment_note: string | null;
  }[];
  const bySeries = new Map<string, TermSession[]>();
  for (const r of rows)
    bySeries.set(r.series_code, [
      ...(bySeries.get(r.series_code) ?? []),
      {
        courtId: r.court_id,
        name: r.name,
        instructor: r.instructor,
        coachId: r.coach_id,
        date: r.date,
        startMin: r.start_min,
        endMin: r.end_min,
        capacity: r.capacity,
        price: Number(r.price),
        who: r.who,
        termOffPercent: r.term_off_percent,
        status: r.status,
        details: {
          level: r.level,
          ageMin: r.age_min,
          ageMax: r.age_max,
          description: r.description,
          equipment: r.equipment,
          equipmentNote: r.equipment_note,
        },
      },
    ]);
  const out: TermToRepeat[] = [];
  for (const [seriesCode, sessions] of bySeries) {
    const next = nextTerm(sessions);
    if (next) out.push({ seriesCode, name: next.name, lastDate: sessions[sessions.length - 1].date, next });
  }
  return out.sort((a, b) => a.lastDate.localeCompare(b.lastDate));
}
