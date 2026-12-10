import { coachPayoutLines, coachPayouts, type CoachPayout } from "./coach-schedule";
import { getDb } from "./db";
import { addDays } from "./time";

/**
 * A coach's look back, at their own private link (`/coach/<token>`;
 * docs/features/programmes.md#a-coachs-own-past-and-what-they-are-owed;
 * decided 23 November 2026):
 *
 * - **Their past sessions**: the lessons they gave (`bookings.coach_id`) and
 *   the classes they taught (`classes.coach_id`) in the `PAST_DAYS` before
 *   today, each with how its register stands (lib/attendance.ts): how many
 *   were marked, and how many of them came (present or late). Counts only:
 *   no names, no numbers.
 * - **What they are owed** for a month: their own row of the manager's coach
 *   report (`coachPayouts`) and their own lessons in it (`coachPayoutLines`),
 *   the same calculation, never a second one. The lines carry the date, time,
 *   court, booking reference, fee, whether it is paid and how it stands;
 *   never a student's contact details.
 *
 * Everything here is keyed by the coach the link was made for: nothing of
 * another coach's is read.
 */

/** How far back a coach's page looks. */
export const PAST_DAYS = 60;

export interface PastSession {
  kind: "lesson" | "class";
  id: number;
  date: string;
  startMin: number;
  endMin: number;
  /** The class's name; null for a lesson. */
  name: string | null;
  court: string;
  /** People marked on the register (walk-ins too); 0 where it was not taken. */
  marked: number;
  /** Of them, present or late. */
  came: number;
}

/** A coach's own lessons and classes in the `days` before `today` (not today: that is still on their schedule). */
export async function coachPastSessions(coachId: number, today: string, days: number = PAST_DAYS): Promise<PastSession[]> {
  const from = addDays(today, -days);
  const to = addDays(today, -1);
  const marks = (kind: "lesson" | "class", id: string) =>
    `(SELECT COUNT(*)::int FROM attendance_marks m WHERE m.kind = '${kind}' AND m.session_id = ${id}) AS marked,
     (SELECT COUNT(*)::int FROM attendance_marks m WHERE m.kind = '${kind}' AND m.session_id = ${id} AND m.mark IN ('present', 'late')) AS came`;
  const db = getDb();
  type Row = { id: number; date: string; start_min: number; end_min: number; name: string | null; court: string; marked: number; came: number };
  const lessons = (await db
    .prepare(
      `SELECT b.id, b.date, b.start_min, b.end_min, NULL AS name, c.name AS court, ${marks("lesson", "b.id")}
         FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE b.coach_id = ? AND b.class_id IS NULL AND b.status = 'confirmed' AND b.date BETWEEN ? AND ?`
    )
    .all(coachId, from, to)) as Row[];
  const classes = (await db
    .prepare(
      `SELECT cl.id, cl.date, cl.start_min, cl.end_min, cl.name, c.name AS court, ${marks("class", "cl.id")}
         FROM classes cl JOIN courts c ON c.id = cl.court_id
        WHERE cl.coach_id = ? AND cl.status = 'scheduled' AND cl.date BETWEEN ? AND ?`
    )
    .all(coachId, from, to)) as Row[];
  const as = (kind: "lesson" | "class") => (r: Row): PastSession => ({
    kind,
    id: r.id,
    date: r.date,
    startMin: r.start_min,
    endMin: r.end_min,
    name: r.name,
    court: r.court,
    marked: Number(r.marked),
    came: Number(r.came),
  });
  // Newest first: the page reads back from yesterday.
  return [...lessons.map(as("lesson")), ...classes.map(as("class"))].sort((a, b) => b.date.localeCompare(a.date) || b.startMin - a.startMin);
}

/** A month as `YYYY-MM`, or null. */
export function monthOf(raw: unknown): string | null {
  return typeof raw === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : null;
}

/** The first and last dates of a month (`YYYY-MM`). */
export function monthSpan(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: `${month}-01`, to: addDays(next, -1) };
}

export interface OwedLine {
  /** The lesson's booking: which one it is, with its day, time and court. Never its code (with a number, a customer's own way into the booking). */
  bookingId: number;
  date: string;
  startMin: number;
  endMin: number;
  court: string;
  fee: number;
  paid: boolean;
  status: "held" | "scheduled" | "no_show";
}

export interface CoachOwed {
  month: string;
  from: string;
  to: string;
  /** Their own row of the manager's report for the month; every figure 0 where they had nothing in it. */
  totals: Omit<CoachPayout, "coachId" | "coach">;
  lines: OwedLine[];
}

const NOTHING: CoachOwed["totals"] = {
  lessons: 0,
  hours: 0,
  paidFees: 0,
  unpaidFees: 0,
  scheduledLessons: 0,
  scheduledHours: 0,
  scheduledPaidFees: 0,
  scheduledUnpaidFees: 0,
  noShows: 0,
  noShowFees: 0,
  lateCancels: 0,
  lateCancelFees: 0,
};

/** What this coach is owed for a month, by the manager's report's own calculation, theirs alone. */
export async function coachOwed(coach: { id: number; venueId: number }, month: string): Promise<CoachOwed> {
  const { from, to } = monthSpan(month);
  const row = (await coachPayouts(coach.venueId, from, to)).find((p) => p.coachId === coach.id);
  const { coachId: _id, coach: _name, ...totals } = row ?? { coachId: coach.id, coach: "", ...NOTHING };
  const lines = (await coachPayoutLines(coach.venueId, from, to, coach.id)).map(
    (l): OwedLine => ({ bookingId: l.bookingId, date: l.date, startMin: l.startMin, endMin: l.endMin, court: l.court, fee: l.fee, paid: l.paid, status: l.status })
  );
  return { month, from, to, totals, lines };
}
