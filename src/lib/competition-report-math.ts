/** A recorded result is not necessarily a played match. Administrative
 * outcomes are separated and byes/void fixtures excluded from this rate. */
export type CompetitionKind = "tournament" | "box" | "team";
export interface CompetitionActivity {
  kind: CompetitionKind;
  sport: string;
  events: number;
  cancelled: number;
  entries: number;
  waiting: number;
  withdrawn: number;
  fixtures: number;
  results: number;
  administrative: number;
  pending: number;
  disputed: number;
}
export interface BookingAttendance {
  sport: string;
  bookings: number;
  checkedIn: number;
  noShow: number;
  unrecorded: number;
}
export interface RegisterActivity {
  kind: "class" | "lesson";
  sport: string;
  sessions: number;
  markedSessions: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  customerExcused: number;
}
export interface CompetitionAttendanceReport {
  competitions: CompetitionActivity[];
  attendanceThrough: string | null;
  bookings: BookingAttendance[];
  registers: RegisterActivity[];
}
export function recordedResultFraction(r: Pick<CompetitionActivity,"fixtures"|"results"|"administrative">): number | null {
  return r.fixtures > 0 && Number.isFinite(r.fixtures) && r.results >= 0 && r.administrative >= 0 && r.results + r.administrative <= r.fixtures ? (r.results + r.administrative) / r.fixtures : null;
}
