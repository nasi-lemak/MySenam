import type { UpcomingPreviewRow } from "./upcoming-preview";
import type { ArrivalVenue } from "./venue-arrival";

export interface PreArrival {
  row: UpcomingPreviewRow;
  startsAt: number;
  endsAt: number;
  venue?: ArrivalVenue;
  entryHref?: string;
  /** Only attached after a server-authorised eligibility or hosting check. */
  gameAction?: ArrivalGameAction;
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

export type ArrivalGameAction = { kind: "host" | "manage"; href: string };

type ArrivalBooking = {
  id: number; code: string; status: string; classId: number | null; coachId?: number | null;
  participantId?: number | null; openGameId?: number | null;
};
type ArrivalItem = {
  key: string; kind: string; bookingId: number | null; startsAt: number;
  people: { key: string }[];
};

/** Only a future court session of the account itself, never a family, lesson or match.
 * Eligibility and actual game ownership are checked separately on the server. */
export function arrivalGameCandidate(item: ArrivalItem | undefined, booking: ArrivalBooking | undefined, now: number) {
  if (!item || !booking || item.kind !== "court" || item.key !== `booking-${booking.id}` ||
      item.bookingId !== booking.id || !Number.isFinite(item.startsAt) || item.startsAt <= now ||
      booking.status !== "confirmed" || booking.classId !== null || booking.coachId != null ||
      booking.participantId != null || item.people.length !== 1 || item.people[0].key !== "me") return null;
  return { bookingId: booking.id, code: booking.code, gameId: booking.openGameId ?? null };
}

/** Use the existing share/booking addresses: both the arrival stack and the focused-games stack understand them.
 * The latter renders the focused task at these legacy addresses, without requiring it to be deployed first. */
export function arrivalGameAction(candidate: ReturnType<typeof arrivalGameCandidate>, authorised: boolean): ArrivalGameAction | undefined {
  if (!candidate || !authorised) return undefined;
  if (candidate.gameId !== null) return { kind: "manage", href: `/games?game=${candidate.gameId}` };
  return { kind: "host", href: `/games?booking=${encodeURIComponent(candidate.code)}` };
}

/** Once the session starts, directions and entry remain, not recruitment. */
export function visibleArrivalGameAction(next: PreArrival, now: number): ArrivalGameAction | undefined {
  return arrivalPhase(next, now) && now < next.startsAt ? next.gameAction : undefined;
}
