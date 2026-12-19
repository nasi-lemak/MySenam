import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { myBookingView } from "../src/lib/my-booking-view";
import { cancelBooking, createBooking, createBookingSeries, createCourt, createVenue, findBookingByCode } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/** B306: a week of a weekly booking says which of how many it is, by its date among the series' weeks; a cancelled week keeps the count. */

let court: number;
beforeAll(async () => {
  const v = await createVenue({ name: "Week Hall", area: "PJ", address: "1 Jalan Minggu", phone: "0355550310", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  court = c.court.id;
});

describe("which week of a weekly booking", () => {
  it("numbers each week by its date, a cancelled one still counted; a single booking has none", async () => {
    const series = await createBookingSeries({ courtId: court, date: addDays(todayISO("Asia/Kuala_Lumpur"), 1), hours: [19], weeks: 3, name: "Bala", phone: "0123000310" });
    if (!series.ok) throw new Error(series.error);
    const [first, second, third] = series.bookings;
    expect((await cancelBooking(second.code, second.phone)).ok).toBe(true);
    expect((await myBookingView((await findBookingByCode(first.code))!)).seriesWeek).toEqual({ week: 1, of: 3 });
    expect((await myBookingView((await findBookingByCode(third.code))!)).seriesWeek).toEqual({ week: 3, of: 3 });
    const single = await createBooking({ courtId: court, date: addDays(todayISO("Asia/Kuala_Lumpur"), 2), hours: [8], name: "Bala", phone: "0123000310" });
    if (!single.ok) throw new Error(single.error);
    expect((await myBookingView(single.booking)).seriesWeek).toBeNull();
  });
});
