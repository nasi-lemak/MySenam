import { accountAgenda } from "./agenda-reads";
import { customerCourtName } from "./lanes";
import { listUserBookings } from "./store";
import { addDays, todayISO } from "./time";
import type { T } from "./i18n";
import { upcomingPreview, type PreviewMode } from "./upcoming-preview";

/** Same authorised agenda as the account page, without reading receipts, balances or past booking history. */
export async function readUpcomingPreview(userId: number, t: T, mode: PreviewMode) {
  const bookings = (await listUserBookings(userId, { confirmedSince: addDays(todayISO(), -1) }))
    .map((b) => ({ ...b, courtName: customerCourtName(b.courtName, b, t.locale) }));
  const items = await accountAgenda(userId, bookings, { locale: t.locale });
  return upcomingPreview(t, items, mode);
}
