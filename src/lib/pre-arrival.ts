import type { UpcomingPreviewRow } from "./upcoming-preview";
import type { ArrivalVenue } from "./venue-arrival";

export interface PreArrival {
  row: UpcomingPreviewRow;
  startsAt: number;
  endsAt: number;
  venue?: ArrivalVenue;
  entryHref?: string;
}

export function arrivalPhase(session: Pick<PreArrival, "startsAt" | "endsAt">, now: number): "later" | "soon" | "underway" | null {
  if (!Number.isFinite(session.startsAt) || !Number.isFinite(session.endsAt) || session.endsAt <= now || session.endsAt <= session.startsAt) return null;
  if (session.startsAt <= now) return "underway";
  return session.startsAt - now <= 24 * 60 * 60 * 1000 ? "soon" : "later";
}

/** The promoted item is not repeated in the compact upcoming list. */
export function remainingUpcoming(rows: UpcomingPreviewRow[], next: PreArrival | null) {
  return next ? rows.filter(row => row.key !== next.row.key) : rows;
}
