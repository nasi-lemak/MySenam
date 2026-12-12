import { getDb } from "./db";
import type { Level } from "./games";
import { hasTeaching, isTeachingLanguage, type CoachTeaching, type LessonFormat } from "./coach-teaching-shared";
import type { Sport } from "./types";

export type { ActivityTeaching, CoachTeaching } from "./coach-teaching-shared";

/**
 * What a venue says its coaches prefer to teach (B142; docs/features/programmes.md#what-a-coach-teaches), read and
 * written (migrations 0396 and 0399). Shown, never enforced: nothing here is read by booking, a lesson's coach or its price.
 */

interface Row {
  coach_id: number;
  sport: string;
  levels: string[];
  age_min: number | null;
  age_max: number | null;
  formats: string[];
  specialities: string | null;
  qualifications: string | null;
}

/** The teaching said of each of these coaches, in one read each of the two tables; a coach with nothing said is absent. */
export async function teachingOf(coachIds: number[]): Promise<Map<number, CoachTeaching>> {
  const out = new Map<number, CoachTeaching>();
  if (coachIds.length === 0) return out;
  const db = getDb();
  // One after the other: this is also read inside a coach's save, on its transaction's one connection.
  const languages = (await db
    .prepare("SELECT id, teaching_languages FROM coaches WHERE id = ANY(?::int[]) AND cardinality(teaching_languages) > 0")
    .all(coachIds)) as { id: number; teaching_languages: string[] }[];
  const rows = (await db.prepare("SELECT * FROM coach_teaching WHERE coach_id = ANY(?::int[]) ORDER BY coach_id, sport").all(coachIds)) as Row[];
  const of = (id: number) => {
    const had = out.get(id);
    if (had) return had;
    const made: CoachTeaching = { languages: [], activities: [] };
    out.set(id, made);
    return made;
  };
  for (const l of languages) of(l.id).languages = l.teaching_languages.filter(isTeachingLanguage);
  for (const r of rows)
    of(r.coach_id).activities.push({
      sport: r.sport as Sport,
      levels: r.levels as Level[],
      ageMin: r.age_min,
      ageMax: r.age_max,
      formats: r.formats as LessonFormat[],
      specialities: r.specialities,
      qualifications: r.qualifications,
    });
  for (const [id, t] of out) if (!hasTeaching(t)) out.delete(id);
  return out;
}

/**
 * Replace what is said of a coach's teaching (read by `readTeaching`), inside the caller's transaction: the activities
 * said, and none for those left blank or no longer coached.
 */
export async function writeTeaching(coachId: number, teaching: CoachTeaching): Promise<void> {
  const db = getDb();
  await db.prepare("UPDATE coaches SET teaching_languages = ?::text[] WHERE id = ?").run(teaching.languages, coachId);
  await db.prepare("DELETE FROM coach_teaching WHERE coach_id = ?").run(coachId);
  for (const a of teaching.activities)
    await db
      .prepare(
        `INSERT INTO coach_teaching (coach_id, sport, levels, age_min, age_max, formats, specialities, qualifications)
         VALUES (?, ?, ?::text[], ?, ?, ?::text[], ?, ?)`
      )
      .run(coachId, a.sport, a.levels, a.ageMin, a.ageMax, a.formats, a.specialities, a.qualifications);
}

/** Forget what was said for activities the coach no longer coaches. */
export async function dropTeachingOutside(coachId: number, sports: readonly string[]): Promise<void> {
  await getDb().prepare("DELETE FROM coach_teaching WHERE coach_id = ? AND NOT (sport = ANY(?::text[]))").run(coachId, [...sports]);
}
