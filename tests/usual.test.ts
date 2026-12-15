import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { GET as usualRoute } from "../src/app/api/my/usual/route";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createResources } from "../src/lib/resources";
import { cancelUserBooking, createBooking, createVenue } from "../src/lib/store";
import { addDays, dayOfWeek, slotStartsAt, todayISO } from "../src/lib/time";
import { savePlayerPreferences } from "../src/lib/player-preferences-read";
import { defaultPreferences } from "../src/lib/player-preferences";
import { addFavourite } from "../src/lib/favourites";
import { usualFor, usualOptions, type Usual } from "../src/lib/usual";

/**
 * Where an account usually plays (lib/usual.ts, `/api/my/usual`,
 * docs/features/booking.md#your-usual): from its own bookings, by venue and
 * activity, most played first, with its usual start, length and days; the
 * next free times near the usual one on those days, any court; cancelled
 * bookings, classes, other people's and suspended venues left out.
 */

const REAL_TODAY = todayISO();
/** The next date on or after `from` that is this weekday (0 Sunday). */
const nextWeekday = (from: string, day: number) => {
  let d = from;
  while (dayOfWeek(d) !== day) d = addDays(d, 1);
  return d;
};
// Two Thursdays at 8 PM, an hour each, then a day "after" them, when they are history.
const THURSDAYS = [0, 7].map((w) => addDays(nextWeekday(addDays(REAL_TODAY, 1), 4), w));
const AFTER = addDays(THURSDAYS[1], 1);

let hall: number; // one badminton court
let pitch: number; // futsal
let closedVenue: number;
let user: { id: number; cookie: string };
let n = 0;

async function account() {
  const made = await registerUser({ name: `Regular ${++n}`, email: `usual${n}@example.my`, phone: `01700${String(10000 + n)}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { id: made.user.id, phone: made.user.phone, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function venue(name: string, sport: string) {
  const v = await createVenue({ name, area: "Ipoh", address: `1 ${name}`, phone: "0512340000", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const made = await createResources({ venueId: v.venue.id, sport, count: 1, offPeakRate: 20, peakRate: 20 });
  if (!made.ok) throw new Error(made.error);
  return { venueId: v.venue.id, courtId: made.courts[0].id };
}

const book = async (courtId: number, date: string, hour: number, who: { id: number }, extra: Record<string, unknown> = {}) => {
  const made = await createBooking({ courtId, date, hours: [hour], name: "Regular", phone: "0170000001", userId: who.id, ...extra });
  if (!made.ok) throw new Error(made.error);
  return made.booking.id;
};

beforeAll(async () => {
  const h = await venue("Usual Hall", "badminton");
  hall = h.venueId;
  const p = await venue("Usual Pitch", "futsal");
  pitch = p.venueId;
  const c = await venue("Closed Courts", "badminton");
  closedVenue = c.venueId;
  user = await account();
  const stranger = await account();
  for (const date of THURSDAYS) await book(h.courtId, date, 20, user);
  await book(p.courtId, THURSDAYS[0], 18, user);
  // Cancelled, somebody else's, and at a venue later suspended: none of them count.
  await cancelUserBooking(user.id, await book(p.courtId, THURSDAYS[1], 18, user));
  await book(h.courtId, addDays(THURSDAYS[0], 1), 9, stranger);
  await book(c.courtId, THURSDAYS[0], 10, user);
  await book(c.courtId, THURSDAYS[1], 10, user);
  await getDb().prepare("UPDATE venues SET suspended_at = now() WHERE id = ?").run(closedVenue);
});

afterEach(() => vi.useRealTimers());

/** As though it were the day after the last of them, in the morning in Kuala Lumpur. */
const later = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${AFTER}T01:00:00Z`));
};

describe("where an account usually plays", () => {
  it("is nothing until a booking is in the past", async () => {
    expect(await usualFor(user.id)).toEqual([]);
  });

  it("groups its own bookings by venue and activity, most played first, with the usual start, length and days", async () => {
    later();
    const usual = await usualFor(user.id);
    expect(usual).toEqual([
      { venueId: hall, venueName: "Usual Hall", venueArea: "Ipoh", sport: "badminton", startMin: 20 * 60, minutes: 60, weekdays: [4], times: 2 },
      // Once only, the cancelled one left out: no days to go by.
      { venueId: pitch, venueName: "Usual Pitch", venueArea: "Ipoh", sport: "futsal", startMin: 18 * 60, minutes: 60, weekdays: [], times: 1 },
    ]);
    expect(await usualFor(user.id, { venueIds: [pitch] })).toHaveLength(1);
    expect(await usualFor(user.id, { venueIds: [] })).toEqual([]);
  });

  it("offers the next free times near the usual one, on its usual days, any court", async () => {
    later();
    const [hallUsual] = await usualFor(user.id);
    // The next Thursday at 8 PM is taken by somebody else: the nearest free start that day instead.
    const next = nextWeekday(AFTER, 4);
    const other = await account();
    await book((await getDb().prepare("SELECT id FROM courts WHERE venue_id = ?").get(hall) as { id: number }).id, next, 20, other);
    const options = await usualOptions(hallUsual);
    expect(options.length).toBe(2);
    for (const o of options) {
      expect(dayOfWeek(o.date)).toBe(4);
      expect(Math.abs(o.startMin - 20 * 60)).toBeLessThanOrEqual(60);
      expect(o.endMin - o.startMin).toBe(60);
    }
    expect(options[0]).toMatchObject({ date: next, totalPrice: 20 });
    expect(options[0].startMin).not.toBe(20 * 60);
    expect(options[1]).toMatchObject({ date: addDays(next, 7), startMin: 20 * 60 });
  });

  it("skips a whole busy day before choosing the next real option", async () => {
    later();
    const usual: Usual = { venueId: pitch, venueName: "Usual Pitch", venueArea: "Ipoh", sport: "futsal", startMin: 18 * 60, minutes: 60, weekdays: [], times: 2 };
    const busy = [{ startsAt: slotStartsAt(AFTER, 0, "Asia/Kuala_Lumpur").getTime(), endsAt: slotStartsAt(AFTER, 24, "Asia/Kuala_Lumpur").getTime() }];
    const options = await usualOptions(usual, 3, busy);
    expect(options.map(o => o.date)).toEqual([addDays(AFTER, 1), addDays(AFTER, 2), addDays(AFTER, 3)]);
  });

  it("with no usual days, looks at every day", async () => {
    later();
    const usual: Usual = { venueId: pitch, venueName: "Usual Pitch", venueArea: "Ipoh", sport: "futsal", startMin: 18 * 60, minutes: 60, weekdays: [], times: 1 };
    const options = await usualOptions(usual);
    expect(options.map((o) => o.date)).toEqual([AFTER, addDays(AFTER, 1), addDays(AFTER, 2)]);
  });
});

describe("GET /api/my/usual", () => {
  const ask = (cookie?: string) => usualRoute(new NextRequest("http://localhost/api/my/usual", { headers: cookie ? { cookie } : {} }));

  it("answers only the account itself, privately, with the times", async () => {
    later();
    const signedOut = await ask();
    expect(signedOut.status).toBe(401);
    const res = await ask(user.cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await res.json()) as { usual: (Usual & { options: unknown[] })[] };
    expect(body.usual.map((u) => [u.venueName, u.options.length > 0])).toEqual([
      ["Usual Hall", true],
      ["Usual Pitch", true],
    ]);
  });
});


describe("starter opportunity preview", () => {
  it("uses an explicitly saved public venue without any booking history, and respects opt-out", async () => {
    const newcomer = await account();
    later();
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const ask = () => usualRoute(new NextRequest("http://localhost/api/my/usual?opportunities=1", { headers: { cookie: newcomer.cookie } }));
      await savePlayerPreferences(newcomer.id, { ...defaultPreferences(), sports: ["badminton"], favouriteOnly: true, startMin: 1200, minutes: 60, maxCourtPrice: 20, activities: ["court"] });
      expect((await (await ask()).json()).starter.status).toBe("none");
      expect((await addFavourite(newcomer.id, hall)).ok).toBe(true);
      const res = await ask();
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      const body = await res.json();
      expect(body.usual).toEqual([]);
      expect(body.starter.status).toBe("matches");
      expect(body.starter.rows).toHaveLength(1);
      expect(body.starter.rows[0]).toMatchObject({ kind: "court", venue: "Usual Hall", favourite: true, sport: "badminton", price: 20 });
      await savePlayerPreferences(newcomer.id, { ...defaultPreferences(), enabled: false });
      expect(await (await ask()).json()).toEqual({ usual: [] });
    } finally { vi.unstubAllEnvs(); }
  });
});
