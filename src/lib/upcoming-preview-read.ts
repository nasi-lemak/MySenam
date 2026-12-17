import { readPostSession } from "./post-session-read";
import { readPreArrival } from "./pre-arrival-read";
import { arrivalGameAction, arrivalGameCandidate, type PreArrival } from "./pre-arrival";
import { hostableBookings } from "./games";
import { getDb } from "./db";
import type { AgendaItem } from "./agenda";
import type { UserBookingRow } from "./store";
import { accountAgenda } from "./agenda-reads";
import { customerCourtName } from "./lanes";
import { listUserBookings } from "./store";
import { addDays, todayISO } from "./time";
import type { T } from "./i18n";
import { upcomingPreview, type PreviewMode } from "./upcoming-preview";

/** Same authorised agenda as the account page, without reading receipts, balances or past booking history. */
async function readAgenda(userId: number, t: T) {
  const bookings = (await listUserBookings(userId, { confirmedSince: addDays(todayISO(), -1) }))
    .map((b) => ({ ...b, courtName: customerCourtName(b.courtName, b, t.locale) }));
  const items = await accountAgenda(userId, bookings, { locale: t.locale });
  return { bookings, items };
}

export async function readUpcomingPreview(userId: number, t: T, mode: PreviewMode) {
  const { items } = await readAgenda(userId, t);
  return upcomingPreview(t, items, mode);
}

/** Enrich only the promoted card, and only where an authorised future court is its session.
 * Failure is non-essential: the arrival card, directions and check-in still work. */
async function withHostingAction(userId: number, next: PreArrival | null, items: AgendaItem[], bookings: UserBookingRow[]): Promise<PreArrival | null> {
  if (!next) return null;
  const item = items.find((i) => i.key === next.row.key);
  const booking = bookings.find((b) => b.id === item?.bookingId);
  const candidate = arrivalGameCandidate(item, booking, Date.now());
  if (!candidate) return next;
  try {
    const authorised = candidate.gameId === null
      ? (await hostableBookings(userId)).includes(candidate.code)
      : Boolean(await getDb().prepare("SELECT 1 FROM open_games WHERE id = ? AND booking_id = ? AND host_id = ? AND status <> 'cancelled'")
          .get(candidate.gameId, candidate.bookingId, userId));
    const gameAction = arrivalGameAction(candidate, authorised);
    return gameAction ? { ...next, gameAction } : next;
  } catch {
    return next;
  }
}

export async function readUpcomingHome(userId: number, t: T, followUp = true) {
  const { bookings, items } = await readAgenda(userId, t);
  const [next, recent] = await Promise.all([
    readPreArrival(t, items, bookings).then((next) => withHostingAction(userId, next, items, bookings)).catch(() => null),
    followUp ? readPostSession(userId, t).catch(() => null) : Promise.resolve(null),
  ]);
  return { rows: upcomingPreview(t, items, "all"), next, recent };
}
