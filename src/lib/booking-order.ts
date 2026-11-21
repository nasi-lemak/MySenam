/**
 * The order an account's bookings are listed in (docs/features/booking.md#bookings-on-the-account): those still to come soonest
 * first, so the next one is at the top, and those past or cancelled newest first. The list from the server keeps its own order
 * (newest date first, which other screens read); a page sorts it for showing.
 */
type Dated = { date: string; startHour: number; id: number };

export function upcomingSoonestFirst<B extends Dated>(list: B[]): B[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour || a.id - b.id);
}

export function pastNewestFirst<B extends Dated>(list: B[]): B[] {
  return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.startHour - a.startHour || b.id - a.id);
}
