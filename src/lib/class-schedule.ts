import { addDays, dayOfWeek } from "./time";
import { MAX_CLASS_WEEKS } from "./types";
import { detailsOf, type ClassDetails } from "./class-details-shared";

/**
 * When a class series runs, and the term after it (docs/features/programmes.md#classes).
 *
 * A series repeats for a number of weeks from its first date, on its first date's weekday or on several weekdays
 * chosen (0 Sunday … 6 Saturday, as `dayOfWeek` counts). Pure, so the dashboard's form and the server agree.
 */

/** Every date a series from `date` for `weeks` weeks runs on: each chosen weekday in those weeks, the first date's own when none are chosen. */
export function classDates(date: string, weeks: number, weekdays?: readonly number[] | null): string[] {
  if (!weekdays || weekdays.length === 0) return Array.from({ length: weeks }, (_, week) => addDays(date, week * 7));
  const days = new Set(weekdays);
  const out: string[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(date, i);
    if (days.has(dayOfWeek(d))) out.push(d);
  }
  return out;
}

/** Why the weekdays given cannot be used for a series starting on `date`, or null when they can. */
export function weekdaysRefusal(date: string, weekdays: unknown): string | null {
  if (weekdays === undefined || weekdays === null) return null;
  if (!Array.isArray(weekdays) || weekdays.length === 0 || weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
    return "Weekdays are whole numbers from 0 (Sunday) to 6 (Saturday).";
  if (new Set(weekdays).size !== weekdays.length) return "Give each weekday once.";
  if (!weekdays.includes(dayOfWeek(date))) return "The first date must fall on one of the weekdays chosen.";
  return null;
}

/** A session of a series, as much of it as the next term is made from. */
export interface TermSession {
  courtId: number;
  name: string;
  instructor: string;
  coachId?: number | null;
  date: string;
  startMin: number;
  endMin: number;
  capacity: number;
  price: number;
  who: "anyone" | "women" | "men";
  termOffPercent?: number | null;
  status: "scheduled" | "cancelled";
  /** What it says about itself (lib/class-details-shared.ts). */
  details?: Partial<ClassDetails>;
}

/** What the form to schedule a class is filled with for the term after one: for the manager to read, change and confirm. */
export interface NextTerm {
  courtId: number;
  name: string;
  instructor: string;
  coachId: number | null;
  /** The first session of the next term. */
  date: string;
  start: number;
  end: number;
  capacity: number;
  price: number;
  who: "anyone" | "women" | "men";
  termOffPercent: number | null;
  weeks: number;
  weekdays: number[];
  /** The last session's level, ages, description and equipment. */
  details: ClassDetails;
}

/** The Monday of the week a date is in. */
function mondayOf(date: string): string {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

/**
 * The term after a series: the same class, instructor, place, price, places, times and details (the last session's, where they
 * were changed during the term), on the same weekdays and for as many weeks, starting the week after it ends (weeks
 * start on Monday), on the first of its weekdays that week. Null for a series with no sessions.
 */
export function nextTerm(sessions: readonly TermSession[]): NextTerm | null {
  if (sessions.length === 0) return null;
  const all = [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  const held = all.filter((s) => s.status === "scheduled");
  const last = (held.length > 0 ? held : all)[(held.length > 0 ? held : all).length - 1];
  // Weekdays and length from every session, a cancelled one too: a term with one week called off is still that term.
  const weekdays = [...new Set(all.map((s) => dayOfWeek(s.date)))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const weeks = Math.min(MAX_CLASS_WEEKS, Math.max(1, Math.ceil(all.length / weekdays.length)));
  const monday = addDays(mondayOf(all[all.length - 1].date), 7);
  const date = classDates(monday, 1, weekdays)[0];
  return {
    courtId: last.courtId,
    name: last.name,
    instructor: last.instructor,
    coachId: last.coachId ?? null,
    date,
    start: last.startMin,
    end: last.endMin,
    capacity: last.capacity,
    price: last.price,
    who: last.who,
    termOffPercent: last.termOffPercent ?? null,
    weeks,
    weekdays,
    details: detailsOf(last.details ?? {}),
  };
}

