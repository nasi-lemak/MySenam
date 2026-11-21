/**
 * The bookings a guest made or opened on this device, so My Booking lists them without the code and phone being typed
 * again (docs/features/booking.md#finding-your-booking). Only in this browser, never sent anywhere: each one's own signed link
 * (lib/booking-access.ts), as the confirmation already gave it. Gone with the guest's "Not … ? Clear", and never kept at
 * the venue's counter. Storage can be missing or refuse, so every touch may fail quietly.
 */

const KEY = "mysenam.bookings";
const MOST = 10;

export interface DeviceBooking {
  code: string;
  date: string;
  /** Its own link on My Booking: `/my-booking?code=…&t=…`. */
  link: string;
  venue?: string;
}

export function deviceBookings(today: string): DeviceBooking[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as DeviceBooking[]) : [];
    return list
      .filter((b) => typeof b?.code === "string" && typeof b.link === "string" && b.link.startsWith("/my-booking?") && typeof b.date === "string" && b.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function rememberBooking(b: DeviceBooking): void {
  try {
    if (!b.link.startsWith("/my-booking?")) return;
    const raw = window.localStorage.getItem(KEY);
    const list = (raw ? (JSON.parse(raw) as DeviceBooking[]) : []).filter((x) => x?.code !== b.code);
    window.localStorage.setItem(KEY, JSON.stringify([{ code: b.code, date: b.date, link: b.link, venue: b.venue?.slice(0, 80) }, ...list].slice(0, MOST)));
  } catch {
    // Nowhere to keep it; the code and phone still find it.
  }
}

export function forgetBookings(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}
