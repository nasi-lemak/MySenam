import { slotStartsAt } from "./time";
import type { Sport } from "./types";

/** Presentation order only. Server eligibility is authoritative; this never grants hosting permission. */
export function rankHostBookings<T extends {
  code: string; date: string; startHour: number; venueTimeZone?: string;
  status: string; classId: number | null; sport: Sport;
}>(bookings: readonly T[], eligible: readonly string[], hosted: readonly string[], sport: Sport | "", now: Date): T[] {
  const allowed = new Set(eligible);
  const used = new Set(hosted);
  return bookings
    .filter((b) => b.status === "confirmed" && b.classId === null && allowed.has(b.code) && !used.has(b.code))
    .map((booking) => ({ booking, at: slotStartsAt(booking.date, booking.startHour, booking.venueTimeZone).getTime() }))
    .filter((b) => b.at > now.getTime())
    .sort((a, b) => (sport ? Number(b.booking.sport === sport) - Number(a.booking.sport === sport) : 0)
      || a.at - b.at || a.booking.code.localeCompare(b.booking.code))
    .map((b) => b.booking);
}
