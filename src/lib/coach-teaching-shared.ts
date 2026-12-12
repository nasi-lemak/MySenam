import type { Level } from "./games";
import { intlTag } from "./region";
import type { Sport } from "./types";

/**
 * What a venue says a coach prefers to teach (B142; docs/features/programmes.md#what-a-coach-teaches): for each activity
 * they coach, the levels, ages and kinds of lesson, their specialities and their qualifications as the venue declares them
 * (its staff enter them: nothing is entered at the coach's own link); and the languages they teach in. Every part is optional and a preference: shown to customers where the venue said it,
 * never a condition of booking (no lesson is refused by it), and never read as suiting everybody where nothing was said.
 * Qualifications are free text, recorded and shown as declared, never verified and sorted into no kind. Browser-safe: no database
 * (lib/coach-teaching.ts reads and writes them).
 */

/** The app's playing levels (lib/games.ts `LEVELS`); no "all levels", which would be read into an empty choice. */
export const TEACHING_LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const satisfies readonly Level[];
/** One-to-one, two or three together, or a group. */
export const LESSON_FORMATS = ["private", "semi_private", "group"] as const;
export type LessonFormat = (typeof LESSON_FORMATS)[number];

/**
 * The languages a coach may be said to teach in (B142): ISO 639 codes, the app's own four first, then those spoken in
 * the region and beyond. Named in the reader's language by Intl (`teachingLanguageName`), never typed, so the list is
 * data: a language is added here, not in a dictionary or a migration (migration 0399 checks only the codes' shape).
 */
export const TEACHING_LANGUAGES = [
  "en", "ms", "zh", "ta",
  "yue", "nan", "hak", "iba", "id", "jv", "th", "vi", "fil", "my", "km", "lo",
  "hi", "te", "ml", "pa", "bn", "ur", "ne", "si", "ar", "ja", "ko",
  "fr", "de", "es", "pt", "it", "ru", "nl",
] as const;
export type TeachingLanguage = (typeof TEACHING_LANGUAGES)[number];
export const isTeachingLanguage = (v: unknown): v is TeachingLanguage => (TEACHING_LANGUAGES as readonly unknown[]).includes(v);

const languageNames = new Map<string, Intl.DisplayNames | null>();
/** A language's name in the reader's language ("Cantonese", "粤语"), by Intl; its code where Intl has none. */
export function teachingLanguageName(code: string, locale: string): string {
  if (!languageNames.has(locale)) {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([intlTag(locale)], { type: "language", fallback: "none" });
    } catch {
      // A browser without Intl.DisplayNames: the code, below.
    }
    languageNames.set(locale, names);
  }
  try {
    return languageNames.get(locale)?.of(code) ?? code;
  } catch {
    return code;
  }
}

export const SPECIALITIES_MAX = 120;
export const QUALIFICATIONS_MAX = 200;
/** Ages are whole years from 0 to this, as a class's. */
export const TEACHING_AGE_MAX = 99;

export interface ActivityTeaching {
  sport: Sport;
  /** Empty: not said. */
  levels: Level[];
  ageMin: number | null;
  ageMax: number | null;
  /** Empty: not said. */
  formats: LessonFormat[];
  specialities: string | null;
  /** As the venue declares them (its staff enter them): never checked, never graded. */
  qualifications: string | null;
}

export interface CoachTeaching {
  /** The languages they teach in (`TEACHING_LANGUAGES`); empty: not said. */
  languages: TeachingLanguage[];
  /** Only activities with something said. */
  activities: ActivityTeaching[];
}

/** Whether anything is said for the activity. */
export function saysAnything(a: Omit<ActivityTeaching, "sport">): boolean {
  return a.levels.length > 0 || a.ageMin !== null || a.ageMax !== null || a.formats.length > 0 || a.specialities !== null || a.qualifications !== null;
}

const text = (raw: unknown, max: number): string | null => {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/**
 * What customers must not be shown in a coach's specialities or qualifications, which are public: an email address, a
 * link (to a certificate or any private document), or a run of nine or more digits (a phone number, a certificate's or
 * an identity number). The venue may keep those, but not here.
 */
const PRIVATE_DETAIL = /[^\s@]+@[^\s@]+\.[^\s@]+|https?:\/\/|www\.|\d(?:[\s.-]?\d){8,}/i;

const age = (raw: unknown): number | null | "bad" => {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= TEACHING_AGE_MAX ? n : "bad";
};

/**
 * The teaching as given on the coach's form, for the activities the coach coaches (`sports`): each kept only where
 * something is said; or why not. Unknown levels, kinds of lesson and languages are dropped, never widened.
 */
export function readTeaching(raw: unknown, sports: readonly Sport[]): { ok: true; value: CoachTeaching } | { ok: false; error: string } {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const languages = Array.isArray(body.languages) ? TEACHING_LANGUAGES.filter((l) => (body.languages as unknown[]).includes(l)) : [];
  const activities: ActivityTeaching[] = [];
  for (const item of Array.isArray(body.activities) ? (body.activities as Record<string, unknown>[]) : []) {
    if (!item || typeof item !== "object" || !sports.includes(item.sport as Sport)) continue;
    if (activities.some((a) => a.sport === item.sport)) continue;
    const ageMin = age(item.ageMin);
    const ageMax = age(item.ageMax);
    if (ageMin === "bad" || ageMax === "bad") return { ok: false, error: `Ages are whole years, 0 to ${TEACHING_AGE_MAX}.` };
    if (ageMin !== null && ageMax !== null && ageMin > ageMax) return { ok: false, error: "The youngest age is above the oldest." };
    const listed = (v: unknown) => (Array.isArray(v) ? v : []);
    const one: ActivityTeaching = {
      sport: item.sport as Sport,
      levels: TEACHING_LEVELS.filter((l) => listed(item.levels).includes(l)),
      ageMin,
      ageMax,
      formats: LESSON_FORMATS.filter((f) => listed(item.formats).includes(f)),
      specialities: text(item.specialities, SPECIALITIES_MAX),
      qualifications: text(item.qualifications, QUALIFICATIONS_MAX),
    };
    if ([one.specialities, one.qualifications].some((said) => said !== null && PRIVATE_DETAIL.test(said)))
      return { ok: false, error: "Leave contact details, links and certificate or identity numbers out of specialities and qualifications: customers see them." };
    if (saysAnything(one)) activities.push(one);
  }
  return { ok: true, value: { languages, activities } };
}

/** Whether anything is said of the coach's teaching at all. */
export function hasTeaching(t: CoachTeaching | null | undefined): t is CoachTeaching {
  return !!t && (t.languages.length > 0 || t.activities.length > 0);
}

/**
 * The age groups customers may filter coaches by (B142, the owner's decision of 11 December 2026: practical filters from
 * the structured information there is), each a span of whole years. A coach is in a group where the ages the venue said
 * for an activity overlap it ("8+" reaches adults; "up to 12" only children); a coach with no age said is in none.
 */
export const TEACHING_AGE_GROUPS = [
  { key: "children", min: 0, max: 12 },
  { key: "teens", min: 13, max: 17 },
  { key: "adults", min: 18, max: TEACHING_AGE_MAX },
] as const;
export type TeachingAgeGroup = (typeof TEACHING_AGE_GROUPS)[number]["key"];

export const isTeachingAgeGroup = (v: unknown): v is TeachingAgeGroup => TEACHING_AGE_GROUPS.some((g) => g.key === v);
export const isTeachingLevel = (v: unknown): v is (typeof TEACHING_LEVELS)[number] => (TEACHING_LEVELS as readonly unknown[]).includes(v);
export const isLessonFormat = (v: unknown): v is LessonFormat => (LESSON_FORMATS as readonly unknown[]).includes(v);

/** The ages in figures, the same in every language: "8–12", "8+", "up to 12". */
export function teachingAges(a: Pick<ActivityTeaching, "ageMin" | "ageMax">): string {
  return a.ageMin !== null && a.ageMax !== null ? `${a.ageMin}–${a.ageMax}` : a.ageMin !== null ? `${a.ageMin}+` : a.ageMax !== null ? `≤${a.ageMax}` : "";
}
