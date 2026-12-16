import { readPostSession } from "./post-session-read";
import { readPreArrival } from "./pre-arrival-read";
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

export async function readUpcomingHome(userId: number, t: T, followUp = true) {
  const { bookings, items } = await readAgenda(userId, t);
  const [next, recent] = await Promise.all([
    readPreArrival(t, items, bookings).catch(() => null),
    followUp ? readPostSession(userId, t).catch(() => null) : Promise.resolve(null),
  ]);
  return { rows: upcomingPreview(t, items, "all"), next, recent };
}
