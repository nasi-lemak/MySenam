import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { programmeActivity } from "../src/lib/programme-report";
import { getDb } from "../src/lib/db";
import { cancelClassSession, createClassSessions, createCourt, createVenue, enrolInClass } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

describe("programme reporting", () => {
  it("counts scheduled capacity once, excludes cancelled sessions and test enrolments, and keeps venues separate", async () => {
    const date = addDays(todayISO(), 5);
    const makeStudio = async (name: string) => {
      const v = await createVenue({ name, area: "Ipoh", address: "Test address", phone: "0555551212", openHour: 8, closeHour: 22 });
      if (!v.ok) throw new Error(v.error);
      const c = await createCourt({ venueId: v.venue.id, name: "Studio", sport: "gym", capacity: 10, offPeakRate: 10, peakRate: 10 });
      if (!c.ok) throw new Error(c.error);
      return { venueId: v.venue.id, courtId: c.court.id };
    };
    const a = await makeStudio("Programme A");
    const b = await makeStudio("Programme B");
    const schedule = async (courtId: number, hour: number, capacity: number) => {
      const made = await createClassSessions({ courtId, name: "Class", instructor: "Coach", date, startHour: hour, endHour: hour + 1, capacity, price: 20 });
      if (!made.ok) throw new Error(made.error);
      return made.classes[0].id;
    };
    const first = await schedule(a.courtId, 10, 4);
    await schedule(a.courtId, 12, 6);
    const cancelled = await schedule(a.courtId, 14, 8);
    const other = await schedule(b.courtId, 10, 5);
    expect((await cancelClassSession(cancelled)).ok).toBe(true);
    for (const [classId, phone] of [[first, "0125551001"], [first, "0125551002"], [other, "0125551003"]] as const) {
      expect((await enrolInClass({ classId, name: "Student", phone })).ok).toBe(true);
    }
    // Set explicit real/test flags independently of venue publication defaults.
    await getDb().prepare("UPDATE bookings SET test = false WHERE class_id IN (?, ?)").run(first, other);
    await getDb().prepare("UPDATE bookings SET test = true WHERE class_id = ? AND phone = ?").run(first, "0125551002");
    expect(await programmeActivity(a.venueId, date, date)).toEqual([{
      sport: "gym", scheduledClasses: 2, cancelledClasses: 1, offeredPlaces: 10, enrolledPlaces: 1, coachedBookings: 0, coachedBookingHours: 0,
    }]);
    expect(await programmeActivity(b.venueId, date, date)).toEqual([{
      sport: "gym", scheduledClasses: 1, cancelledClasses: 0, offeredPlaces: 5, enrolledPlaces: 1, coachedBookings: 0, coachedBookingHours: 0,
    }]);
    expect(await programmeActivity(a.venueId, addDays(date, 1), addDays(date, 1))).toEqual([]);
  });
});
