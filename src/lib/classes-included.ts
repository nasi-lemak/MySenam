import { NO_CLASSES_INCLUDED, type ClassesIncluded } from "./types";

/**
 * What a membership plan includes of the venue's classes, read from where it is kept (migration 0371): a plan's columns, a
 * membership's tier read live, or a term's benefits snapshot. Anything unreadable is none, so nothing is given by mistake.
 * Apart from lib/class-allowances.ts, which uses it, so lib/store.ts can read it without a cycle.
 */
export function classesFromColumns(kind: unknown, perMonth: unknown, activities: unknown): ClassesIncluded {
  let list: unknown = activities;
  if (typeof activities === "string") {
    try {
      list = JSON.parse(activities);
    } catch {
      list = null;
    }
  }
  const acts = Array.isArray(list) && list.length > 0 && list.every((a) => typeof a === "string") ? (list as string[]) : null;
  if (kind === "unlimited") return { kind: "unlimited", perMonth: null, activities: acts };
  const n = Number(perMonth);
  if (kind === "monthly" && Number.isInteger(n) && n >= 1) return { kind: "monthly", perMonth: n, activities: acts };
  return NO_CLASSES_INCLUDED;
}
