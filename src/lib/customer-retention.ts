import { addDays, isValidDateString } from "./time";

type Period = { from: string; to: string };
export interface CohortWindow extends Period {
  followupFrom: string;
  followupTo: string;
}
export interface CustomerCohort extends CohortWindow {
  acquired: number;
  returned: number;
}
export interface CustomerRetention {
  current: Period;
  previous: Period;
  previousCustomers: number;
  currentCustomers: number;
  retained: number;
  cohorts: CustomerCohort[];
}

/** No rates for tiny denominators: counts are still useful. */
export const MIN_RETENTION_SAMPLE = 5;
export function retentionRate(returned: number, eligible: number): number | null {
  return Number.isInteger(eligible) && Number.isInteger(returned) && eligible >= MIN_RETENTION_SAMPLE && returned >= 0 && returned <= eligible ? returned / eligible : null;
}

/** Compare equal completed periods; then the six latest acquisition months
 * whose entire following calendar month is observable at that same cutoff.
 * The cohort trend deliberately looks back before the selected start date.
 */
export function retentionWindows(from: string, to: string, today: string): { current: Period; previous: Period; cohorts: CohortWindow[] } | null {
  if (![from, to, today].every((date) => isValidDateString(date) && addDays(date, 0) === date) || to < from) return null;
  const end = to < today ? to : addDays(today, -1);
  if (end < from) return null;
  const days = Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1;
  if (days > 400) return null; // same bound as the report endpoint
  const [y, m] = end.split("-").map(Number);
  const month = (offset: number) => new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
  const lastCompleteMonth = end === addDays(month(1), -1) ? 0 : -1;
  const lastAcquisition = lastCompleteMonth - 1;
  const cohorts = Array.from({ length: 6 }, (_, i) => {
    const offset = lastAcquisition - 5 + i;
    return { from: month(offset), to: addDays(month(offset + 1), -1), followupFrom: month(offset + 1), followupTo: addDays(month(offset + 2), -1) };
  });
  return { current: { from, to: end }, previous: { from: addDays(from, -days), to: addDays(from, -1) }, cohorts };
}
