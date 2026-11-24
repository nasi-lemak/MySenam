import type { Level } from "./games";

/**
 * What a class says about itself (docs/features/programmes.md#what-a-class-says-about-itself): a level, the ages it takes, a
 * short description and the equipment. Browser-safe: no database. The server reads and checks them in lib/class-entry.ts.
 */

/** The app's playing levels (lib/games.ts `LEVELS`), and "all levels". */
export const CLASS_LEVELS = ["all", "beginner", "intermediate", "advanced", "competitive"] as const satisfies readonly ("all" | Level)[];
export type ClassLevel = (typeof CLASS_LEVELS)[number];

/** Provided, bring your own, or some provided. */
export const CLASS_EQUIPMENT = ["provided", "bring", "some"] as const;
export type ClassEquipment = (typeof CLASS_EQUIPMENT)[number];

export const CLASS_DESCRIPTION_MAX = 500;
export const EQUIPMENT_NOTE_MAX = 120;
/** Ages are whole years from 0 to this. */
export const CLASS_AGE_MAX = 99;

/** "Repeat for next term": how many days only the term's own students may take places, by default and at most. */
export const PRIORITY_DAYS_DEFAULT = 7;
export const PRIORITY_DAYS_MAX = 14;

export interface ClassDetails {
  level: ClassLevel | null;
  ageMin: number | null;
  ageMax: number | null;
  description: string | null;
  equipment: ClassEquipment | null;
  equipmentNote: string | null;
}

export const NO_DETAILS: ClassDetails = { level: null, ageMin: null, ageMax: null, description: null, equipment: null, equipmentNote: null };

/** A class's details, as it carries them (each absent read as not said). */
export function detailsOf(c: Partial<ClassDetails>): ClassDetails {
  return {
    level: c.level ?? null,
    ageMin: c.ageMin ?? null,
    ageMax: c.ageMax ?? null,
    description: c.description ?? null,
    equipment: c.equipment ?? null,
    equipmentNote: c.equipmentNote ?? null,
  };
}

export function sameDetails(a: Partial<ClassDetails>, b: Partial<ClassDetails>): boolean {
  const x = detailsOf(a);
  const y = detailsOf(b);
  return (Object.keys(x) as (keyof ClassDetails)[]).every((k) => x[k] === y[k]);
}

export function hasAgeRange(c: Partial<Pick<ClassDetails, "ageMin" | "ageMax">>): boolean {
  return (c.ageMin ?? null) !== null || (c.ageMax ?? null) !== null;
}

/** Whether somebody aged `age` (whole years) is within the class's ages; a class with none suits every age. */
export function suitsAge(c: Partial<Pick<ClassDetails, "ageMin" | "ageMax">>, age: number): boolean {
  const min = c.ageMin ?? null;
  const max = c.ageMax ?? null;
  return (min === null || age >= min) && (max === null || age <= max);
}

/** Whether a class is for this level: that level, or all levels. A class that says no level is not matched. */
export function suitsLevel(c: Partial<Pick<ClassDetails, "level">>, level: Level): boolean {
  return c.level === level || c.level === "all";
}

/** The ages in figures, the same in every language, for a refusal's text: "8–12", "8+", "≤12". */
export function agesFigure(c: Partial<Pick<ClassDetails, "ageMin" | "ageMax">>): string {
  const min = c.ageMin ?? null;
  const max = c.ageMax ?? null;
  return min !== null && max !== null ? `${min}–${max}` : min !== null ? `${min}+` : max !== null ? `≤${max}` : "";
}
