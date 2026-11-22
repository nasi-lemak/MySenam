import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { accessCodeFor, createBooking, createCourt, createVenue, getVenue, recordInduction, setPaymentStatus, updateCourt, updateVenue } from "../src/lib/store";
import { todayISO } from "../src/lib/time";
import { doorFor, isUnstaffedMinute, staffingDuring, type Venue } from "../src/lib/types";
import * as venueRoute from "../src/app/api/admin/venues/[id]/route";

/**
 * Staffed times to the minute, judged over a booking's whole span (migration 0365; docs/features/venue-operations.md,
 * "Resources nobody is standing next to"): a desk open 07:30–22:15 is unstaffed at 07:29 and 22:15, not at 07:30 or
 * 22:14; a booking with any minute outside is partly unstaffed; one ending exactly when the desk shuts is staffed. For
 * windows of whole hours the judgement is the one the hour-by-hour check gave, for every booking.
 */

type Staffed = Pick<Venue, "staffedFromMin" | "staffedToMin">;
const desk: Staffed = { staffedFromMin: 7 * 60 + 30, staffedToMin: 22 * 60 + 15 };

describe("unstaffed time to the minute", () => {
  it("is unstaffed from the minute the desk shuts and staffed from the minute it opens", () => {
    expect(isUnstaffedMinute(desk, 7 * 60 + 29)).toBe(true);
    expect(isUnstaffedMinute(desk, 7 * 60 + 30)).toBe(false);
    expect(isUnstaffedMinute(desk, 22 * 60 + 14)).toBe(false);
    expect(isUnstaffedMinute(desk, 22 * 60 + 15)).toBe(true);
    // Across midnight, 21:45 to 05:30: staffed from its start, unstaffed from its end.
    const night: Staffed = { staffedFromMin: 21 * 60 + 45, staffedToMin: 5 * 60 + 30 };
    expect(isUnstaffedMinute(night, 21 * 60 + 44)).toBe(true);
    expect(isUnstaffedMinute(night, 21 * 60 + 45)).toBe(false);
    expect(isUnstaffedMinute(night, 5 * 60 + 29)).toBe(false);
    expect(isUnstaffedMinute(night, 5 * 60 + 30)).toBe(true);
  });

  it("judges a booking by every minute of it", () => {
    // Starts staffed and runs into unstaffed time.
    expect(staffingDuring(desk, 21 * 60, 22 * 60 + 30)).toBe("partly");
    // One minute past the desk's shutting is enough.
    expect(staffingDuring(desk, 21 * 60 + 15, 22 * 60 + 16)).toBe("partly");
    // Ending exactly when the desk shuts: staffed throughout.
    expect(staffingDuring(desk, 21 * 60 + 15, 22 * 60 + 15)).toBe("staffed");
    // Starting exactly when it shuts: unstaffed throughout.
    expect(staffingDuring(desk, 22 * 60 + 15, 23 * 60)).toBe("unstaffed");
    // Starting before it opens, and ending exactly when it opens.
    expect(staffingDuring(desk, 7 * 60, 8 * 60)).toBe("partly");
    expect(staffingDuring(desk, 6 * 60 + 30, 7 * 60 + 30)).toBe("unstaffed");
    // Inside the same hour as a boundary, but on the staffed side of it.
    expect(staffingDuring(desk, 7 * 60 + 30, 7 * 60 + 45)).toBe("staffed");
    expect(staffingDuring(desk, 22 * 60, 22 * 60 + 15)).toBe("staffed");
    // A desk open until 1:30 AM, and a booking from 11:30 PM to 1:30 AM, then to 1:45 AM.
    const late: Staffed = { staffedFromMin: 8 * 60, staffedToMin: 25 * 60 + 30 };
    expect(staffingDuring(late, 23 * 60 + 30, 25 * 60 + 30)).toBe("staffed");
    expect(staffingDuring(late, 23 * 60 + 30, 25 * 60 + 45)).toBe("partly");
    // Across midnight, 21:45 to 05:30.
    const night: Staffed = { staffedFromMin: 21 * 60 + 45, staffedToMin: 5 * 60 + 30 };
    expect(staffingDuring(night, 21 * 60 + 45, 23 * 60)).toBe("staffed");
    expect(staffingDuring(night, 21 * 60, 22 * 60)).toBe("partly");
    expect(staffingDuring(night, 12 * 60, 13 * 60)).toBe("unstaffed");
    // The door follows: partly unstaffed is the code or the counter as the venue sets.
    expect(doorFor({ ...desk, partlyUnstaffed: "code" }, 21 * 60, 22 * 60 + 30)).toEqual({ by: "code", partly: true });
    expect(doorFor({ ...desk, partlyUnstaffed: "counter" }, 21 * 60, 22 * 60 + 30)).toEqual({ by: "counter", partly: true });
    expect(doorFor({ ...desk, partlyUnstaffed: "code" }, 21 * 60, 22 * 60 + 15)).toEqual({ by: "counter", partly: false });
    expect(doorFor({ ...desk, partlyUnstaffed: "code" }, 22 * 60 + 15, 23 * 60)).toEqual({ by: "code", partly: false });
  });

  it("gives every booking the answer the hour-by-hour check gave, for windows of whole hours", () => {
    // The check before migration 0365, on whole hours: each hour the booking touches.
    const hourly = (from: number | null, to: number | null, startMin: number, endMin: number) => {
      const unstaffedHour = (hour: number) =>
        from === null || to === null ? false : from === to ? true : from < to ? hour < from || hour >= to : hour < from && hour >= to;
      let staffed = false;
      let unstaffed = false;
      for (let hour = Math.floor(startMin / 60); hour * 60 < endMin; hour++) {
        if (unstaffedHour(hour)) unstaffed = true;
        else staffed = true;
      }
      return staffed && unstaffed ? "partly" : unstaffed ? "unstaffed" : "staffed";
    };
    const windows: [number | null, number | null][] = [[null, null]];
    for (let from = 0; from <= 28; from++) for (let to = 0; to <= 28; to++) windows.push([from, to]);
    let checked = 0;
    for (const [from, to] of windows) {
      const venue = { staffedFromMin: from === null ? null : from * 60, staffedToMin: to === null ? null : to * 60 };
      for (let start = 0; start < 1680; start += 15) {
        for (const length of [15, 30, 45, 60, 75, 90, 120, 150, 180, 240]) {
          if (start + length > 1680) continue;
          const now = staffingDuring(venue, start, start + length);
          if (now !== hourly(from, to, start, start + length))
            throw new Error(`${from}–${to}, ${start}–${start + length}: ${now}`);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(800_000);
  });
});

describe("staffed times saved to the minute", () => {
  let venueId: number;
  let cookie: string;
  let n = 0;
  const patch = (body: unknown) =>
    venueRoute.PATCH(
      new NextRequest(`http://localhost/api/admin/venues/${venueId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie, "x-forwarded-for": `10.71.${++n % 250}.1` },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: String(venueId) }) }
    );

  beforeAll(async () => {
    const v = await createVenue({ name: "Minute Courts", area: "Ampang", address: "2 Jalan Minit", phone: "03-4251 0000" });
    if (!v.ok) throw new Error("venue");
    venueId = v.venue.id;
    const admin = await createAdmin({ name: "Mina Manager", email: "mina@minutes.test", password: "a long enough password", venueId, role: "manager" });
    if (!admin.ok) throw new Error(admin.error);
    cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.admin.id)).token}`;
  });

  afterEach(() => vi.useRealTimers());

  it("takes minutes or HH:MM through the API, and the older whole hours", async () => {
    const minutes = await patch({ staffedFromMin: 450, staffedToMin: 1335 });
    expect(minutes.status).toBe(200);
    expect((await minutes.json()).venue).toMatchObject({ staffedFromMin: 450, staffedToMin: 1335 });
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: 450, staffedToMin: 1335 });

    expect((await patch({ staffedFromMin: "08:05", staffedToMin: "21:50" })).status).toBe(200);
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: 485, staffedToMin: 1310 });

    // The older form, in hours, means the same whole hours as before.
    expect((await patch({ staffedFrom: 9, staffedTo: 18 })).status).toBe(200);
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: 540, staffedToMin: 1080 });

    // Past midnight, up to 4 AM.
    expect((await patch({ staffedFromMin: 480, staffedToMin: 1530 })).status).toBe(200);
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: 480, staffedToMin: 1530 });

    // Always staffed again.
    expect((await patch({ staffedFromMin: null, staffedToMin: null })).status).toBe(200);
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: null, staffedToMin: null });
  });

  it("refuses a time that is not one, past 4 AM, or half a window", async () => {
    for (const body of [
      { staffedFromMin: 450, staffedToMin: 1681 },
      { staffedFromMin: -1, staffedToMin: 600 },
      { staffedFromMin: 450.5, staffedToMin: 600 },
      { staffedFromMin: "7.30", staffedToMin: 600 },
      { staffedFromMin: "28:30", staffedToMin: 600 },
      { staffedFromMin: true, staffedToMin: 600 },
    ]) {
      const res = await patch(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error).toBe("A staffed time must be a time of day between midnight and the latest close.");
    }
    const half = await patch({ staffedFromMin: 450 });
    expect(half.status).toBe(400);
    expect((await half.json()).error).toContain("both ends");
    expect(await getVenue(venueId)).toMatchObject({ staffedFromMin: null, staffedToMin: null });
    // The store checks the same for its other callers.
    const store = await updateVenue(venueId, { staffedFromMin: 450, staffedToMin: 2000 });
    expect(store.ok).toBe(false);
  });

  it("gives the door code to a booking the desk shuts during, to the minute, and not to one ending as it shuts", async () => {
    const made = await createCourt({ venueId, name: "Night Court", sport: "badminton", offPeakRate: 15, peakRate: 25, capacity: 1, deposit: 0 });
    if (!made.ok) throw new Error(made.error);
    const opened = await updateCourt(made.court.id, { unmanned: true, accessCode: "7319" });
    if (!opened.ok) throw new Error(opened.error);
    const date = todayISO();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${date}T11:30:00+08:00`));
    const booked = await createBooking({ courtId: made.court.id, date, hours: [12, 13], name: "Player", phone: "0169500001" });
    if (!booked.ok) throw new Error(booked.error);
    vi.setSystemTime(new Date(`${date}T12:15:00+08:00`));
    const inducted = await recordInduction({ venueId, phone: "0169500001", name: "Player" });
    if (!inducted.ok) throw new Error(inducted.error);
    await setPaymentStatus(booked.booking.code, true);

    // The booking runs 12:00 to 14:00. A desk shutting at 14:00 is there for all of it.
    expect((await updateVenue(venueId, { staffedFromMin: 480, staffedToMin: 14 * 60, partlyUnstaffed: "code" })).ok).toBe(true);
    const counter = (await accessCodeFor(booked.booking.code, "0169500001"))!;
    expect(counter.ok).toBe(false);
    if (!counter.ok) expect(counter.reason).toBe("staffed-now");

    // Shutting at 13:59, the last minute is unstaffed: the code. Whole hours could only say 13:00 or 14:00.
    expect((await updateVenue(venueId, { staffedFromMin: 480, staffedToMin: 13 * 60 + 59 })).ok).toBe(true);
    const code = (await accessCodeFor(booked.booking.code, "0169500001"))!;
    expect(code.ok).toBe(true);
    if (code.ok) expect(code.accessCode).toBe("7319");

    // Opening at 12:01, the first minute is unstaffed: the code too.
    expect((await updateVenue(venueId, { staffedFromMin: 12 * 60 + 1, staffedToMin: 20 * 60 })).ok).toBe(true);
    expect((await accessCodeFor(booked.booking.code, "0169500001"))!.ok).toBe(true);
  });
});
