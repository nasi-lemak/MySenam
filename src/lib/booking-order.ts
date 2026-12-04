/**
 * The order an account's bookings are listed in (docs/features/booking.md#bookings-on-the-account): those still to come soonest
 * first, so the next one is at the top, and those past or cancelled newest first. The list from the server keeps its own order
 * (newest date first, which other screens read); a page sorts it for showing.
 */
import { isPastSlot } from "./time";

type Dated = { date: string; startHour: number; id: number };

export function upcomingSoonestFirst<B extends Dated>(list: B[]): B[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour || a.id - b.id);
}

export function pastNewestFirst<B extends Dated>(list: B[]): B[] {
  return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.startHour - a.startHour || b.id - a.id);
}

/**
 * Still to come: confirmed and not yet over, on the venue's clock. A booking that ended earlier today is past, not upcoming: it
 * is listed with the earlier ones, not beside a *Change* and a *Cancel* that would only be refused.
 */
export function stillToCome(b: { status: string; date: string; endHour: number; venueTimeZone?: string | null }): boolean {
  return b.status === "confirmed" && !isPastSlot(b.date, b.endHour, b.venueTimeZone ?? undefined);
}
