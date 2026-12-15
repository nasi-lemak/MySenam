import type { AgendaItem } from "./agenda";
import { getDb } from "./db";
import type { T } from "./i18n";
import { arrivalPhase, type PreArrival } from "./pre-arrival";
import { getVenue, type UserBookingRow } from "./store";
import { upcomingPreview } from "./upcoming-preview";
import { arrivalVenue, showArrival } from "./venue-arrival";

type Destination = { venue_id: number };
type BookedDestination = Destination & { status: string; no_show: number; released_unpaid: number | null; hold_until: string | null; payment_status: string; date: string; start_min: number; end_min: number };

/** Only call with the account's already-authorised agenda and its own booking list.
 * No arbitrary request booking IDs, no venue-name matching, no booking secrets in the result. */
export async function readPreArrival(t: T, items: AgendaItem[], bookings: UserBookingRow[], now = Date.now()): Promise<PreArrival | null> {
  const own = new Map(bookings.map(b => [b.id, b]));
  // Bound extra reads even if the account has hundreds of activities.
  for (const item of items.slice(0, 3)) {
    if (!arrivalPhase(item, now)) continue;
    const booking = item.bookingId === null ? undefined : own.get(item.bookingId);
    if (booking && !showArrival(booking, now, booking.venueTimeZone)) continue;
    let venueId: number | undefined;
    if (booking && item.kind !== "challenge") venueId = booking.venueId;
    else if (item.bookingId !== null && item.kind !== "challenge") {
      const found = await getDb().prepare(`SELECT c.venue_id, b.status, b.no_show, b.released_unpaid, b.hold_until, b.payment_status,
        b.date, b.start_min, b.end_min FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?`)
        .get(item.bookingId) as BookedDestination | undefined;
      if (!found || found.status !== "confirmed" || found.no_show || found.released_unpaid ||
          (found.hold_until && found.payment_status === "unpaid")) continue;
      // A game with a pending move retains its previous agreed time. Do not guess its destination.
      if (found.date === item.date && found.start_min === item.startMin && found.end_min === item.endMin) venueId = found.venue_id;
    } else {
      const match = /^tournament-(\d+)$/.exec(item.key);
      const fixture = /^team_league-(\d+)$/.exec(item.key);
      // A ladder challenge may be played elsewhere; do not assume its competition venue.
      const sql = match ? "SELECT t.venue_id FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament_id WHERE m.id = ? AND m.status = 'scheduled'"
        : fixture ? "SELECT l.venue_id FROM team_fixtures f JOIN team_leagues l ON l.id = f.league_id WHERE f.id = ? AND f.status = 'scheduled'" : null;
      if (sql) {
        const found = await getDb().prepare(sql).get(Number((match ?? fixture)![1])) as Destination | undefined;
        if (!found) continue;
        venueId = found.venue_id;
      }
    }
    const venue = venueId === undefined ? null : await getVenue(venueId).catch(() => null);
    const [row] = upcomingPreview(t, [item], "all");
    // Only the account's own booking may open My Booking or its check-in section.
    // Family sessions, joined games and competitions retain their authorised agenda destination.
    const ownBooking = booking && item.key === `booking-${booking.id}` ? booking : undefined;
    if (ownBooking) row.link = `/my-booking?code=${encodeURIComponent(ownBooking.code)}`;
    const canOpenEntry = ownBooking && (ownBooking.checkInToken || ownBooking.checkedInAt || venue?.courts.some(c => c.id === ownBooking.courtId && c.unmanned));
    return { row, startsAt: item.startsAt, endsAt: item.endsAt,
      ...(venue ? { venue: arrivalVenue(venue) } : {}),
      ...(canOpenEntry ? { entryHref: row.link + "#booking-entry" } : {}) };
  }
  return null;
}
