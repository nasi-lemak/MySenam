import { slotStartsAt } from "./time";

export type BusyInterval = { startsAt: number; endsAt: number };

/** Half-open intervals on the venue's clock, including after-midnight business days.
 * Treat family agenda items as busy too, conservatively; no travel-time guarantee. */
export function fitsAgenda(date: string, startHour: number, endHour: number, zone: string | undefined, busy: readonly BusyInterval[], now = Date.now()): boolean {
  const start = slotStartsAt(date, startHour, zone).getTime();
  const end = slotStartsAt(date, endHour, zone).getTime();
  return Number.isFinite(start) && Number.isFinite(end) && start > now && end > start &&
    !busy.some(b => start < b.endsAt && b.startsAt < end);
}

export function fitsRoutine(day: number, startMin: number, usual: { weekdays: number[]; startMin: number; times: number }, tolerance: number): boolean {
  return usual.times >= 2 && (usual.weekdays.length === 0 || usual.weekdays.includes(day)) &&
    Math.abs(startMin - usual.startMin) <= tolerance;
}
