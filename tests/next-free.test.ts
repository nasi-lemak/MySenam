import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { GET as nextFreeRoute } from "../src/app/api/venues/next-free/route";
import { setAccessSettings } from "../src/lib/access";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { NEXT_FREE_DAYS, NEXT_FREE_MAX_SEARCHES, NEXT_FREE_MAX_VENUES, nextFreeTimes } from "../src/lib/next-free";
import { createResources } from "../src/lib/resources";
import { blockSlots, closeVenueDay, createBooking, createVenue, searchAvailability } from "../src/lib/store";
import { addDays } from "../src/lib/time";

/**
 * The next free time on a venue card (lib/next-free.ts, `/api/venues/next-free`,
 * docs/features/discovery.md#the-next-free-time-on-a-card): the earliest publicly bookable board start for the activity and
 * length, from the venue's own today over a week, after its hours, notice, buffers, bookings and blocks and closures;
 * none for a members-only or private venue; null (said *View availability*) when nothing is free in the days looked at;
 * a bounded number of venues and searches whatever is asked, the same queries for a page of cards as for a few.
 */

// Wednesday 3 March 2027, 10:15 in Kuala Lumpur.
const TODAY = "2027-03-03";
const NOW = new Date("2027-03-03T02:15:00Z");
const at = (h: number) => h * 60;

let n = 0;
async function venue(name: string, opts: { openMin?: number; closeMin?: number; sports?: string[] } = {}) {
  const v = await createVenue({ name, area: "Ipoh", address: `1 ${name}`, phone: `05123${String(++n).padStart(5, "0")}`, openMin: opts.openMin ?? at(7), closeMin: opts.closeMin ?? at(23) });
  if (!v.ok) throw new Error(v.error);
  const courts: Record<string, number> = {};
  for (const sport of opts.sports ?? ["badminton"]) {
    const made = await createResources({ venueId: v.venue.id, sport, count: 1, offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    courts[sport] = made.courts[0].id;
  }
  return { id: v.venue.id, courts };
}
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
};
const bad = (venueId: number) => ({ venueId, sport: "badminton" });

let open: Awaited<ReturnType<typeof venue>>;
let afternoon: Awaited<ReturnType<typeof venue>>;
let notice: Awaited<ReturnType<typeof venue>>;
let booked: Awaited<ReturnType<typeof venue>>;
let buffered: Awaited<ReturnType<typeof venue>>;
let blocked: Awaited<ReturnType<typeof venue>>;
let closed: Awaited<ReturnType<typeof venue>>;
let twoSports: Awaited<ReturnType<typeof venue>>;
let club: Awaited<ReturnType<typeof venue>>;
let condo: Awaited<ReturnType<typeof venue>>;
let full: Awaited<ReturnType<typeof venue>>;

const clock = (when: Date = NOW) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(when);
};
afterEach(() => vi.useRealTimers());

beforeAll(async () => {
  // Made the evening before, so everything set up is in the future.
  clock(new Date("2027-03-02T12:00:00Z"));
  open = await venue("Free Hall");
  afternoon = await venue("Afternoon Hall", { openMin: at(16) });
  notice = await venue("Notice Hall");
  ok(await updatePolicy({ court: notice.courts.badminton }, { noticeMinutes: 120 }));
  booked = await venue("Booked Hall");
  ok(await createBooking({ courtId: booked.courts.badminton, date: TODAY, hours: [11], name: "Someone", phone: "0170000001" }));
  buffered = await venue("Buffer Hall");
  ok(await updatePolicy({ court: buffered.courts.badminton }, { bufferAfter: 30 }));
  ok(await createBooking({ courtId: buffered.courts.badminton, date: TODAY, hours: [11], name: "Someone", phone: "0170000002" }));
  blocked = await venue("Blocked Hall");
  ok(await blockSlots(blocked.courts.badminton, TODAY, { start: at(7), end: at(18) }, "Floor repair"));
  closed = await venue("Closed Hall");
  ok(await closeVenueDay(closed.id, TODAY, "Holiday"));
  twoSports = await venue("Two Sports", { sports: ["badminton", "futsal"] });
  ok(await blockSlots(twoSports.courts.futsal, TODAY, { start: at(7), end: at(23) }, "Pitch relaid"));
  club = await venue("Members Club");
  ok(await setAccessSettings(club.id, { access: "members", listed: true }));
  condo = await venue("Condo Courts");
  ok(await setAccessSettings(condo.id, { access: "private" }));
  full = await venue("Full Hall");
  for (let d = 0; d < NEXT_FREE_DAYS + 1; d++) ok(await blockSlots(full.courts.badminton, addDays(TODAY, d), { start: at(7), end: at(23) }, "Taken for the season"));
  vi.useRealTimers();
});

describe("the next free time for a venue card", () => {
  it("is the first start search offers from now, on the venue's own today, at its own hours", async () => {
    clock();
    const found = await nextFreeTimes([bad(open.id), bad(afternoon.id)]);
    // 10:15 now: not 10:00, which has begun; on the hour, as search offers an hour's booking.
    expect(found.get(open.id)).toMatchObject({ date: TODAY, startMin: at(11), endMin: at(12), courtId: open.courts.badminton, totalPrice: 20, days: 0, clockMin: at(11), startsOn: TODAY, sport: "badminton" });
    // Opening at 4 PM: then, never earlier.
    expect(found.get(afternoon.id)).toMatchObject({ date: TODAY, startMin: at(16), days: 0 });
  });

  it("B164: finds a half-hour board start without changing ordinary search cadence", async () => {
    clock();
    const hall = await venue("Half Hour Hall");
    ok(await updatePolicy({ court: hall.courts.badminton }, { startEvery: 30 }));
    expect((await nextFreeTimes([bad(hall.id)])).get(hall.id)).toMatchObject({ date: TODAY, startMin: at(10.5), endMin: at(11.5) });
    const ordinary = await searchAvailability({ sport: "badminton", date: TODAY, venueIds: [hall.id], minutes: 60 });
    expect(ordinary[0]).toMatchObject({ startMin: at(11) });
  });

  it("B164: excludes restricted resources before picking the venue's earliest public start", async () => {
    clock();
    const hall = await venue("Mixed Eligibility Hall", { sports: [] });
    const made = await createResources({ venueId: hall.id, sport: "badminton", count: 2, offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    const [restricted, publicCourt] = made.courts;
    ok(await updatePolicy({ court: restricted.id }, { signOff: true, startEvery: 30 }));
    ok(await updatePolicy({ court: publicCourt.id }, { startEvery: 30 }));
    expect((await nextFreeTimes([bad(hall.id)])).get(hall.id)).toMatchObject({ courtId: publicCourt.id, startMin: at(10.5) });
  });

  it("B164: does not offer a past business date that checkout cannot book", async () => {
    clock(new Date("2027-03-02T16:30:00Z"));
    const hall = await venue("Late Hall", { openMin: at(18), closeMin: at(26) });
    expect((await nextFreeTimes([bad(hall.id)])).get(hall.id)).toMatchObject({ date: TODAY, startMin: at(18), days: 0 });
  });

  it("keeps the notice the venue asks for, and steps round bookings, their buffers and blocks", async () => {
    clock();
    const found = await nextFreeTimes([bad(notice.id), bad(booked.id), bad(buffered.id), bad(blocked.id)]);
    // Two hours' notice from 10:15: 12:15 at the earliest, so 1 PM.
    expect(found.get(notice.id)).toMatchObject({ startMin: at(13), days: 0 });
    // 11 is booked: noon.
    expect(found.get(booked.id)).toMatchObject({ startMin: at(12), days: 0 });
    // 11 is booked and the court keeps half an hour after it: noon would start inside it.
    expect(found.get(buffered.id)).toMatchObject({ startMin: at(13), days: 0 });
    // Blocked until 6 PM.
    expect(found.get(blocked.id)).toMatchObject({ startMin: at(18), days: 0 });
  });

  it("is tomorrow where the venue is closed today, said as tomorrow from its opening", async () => {
    clock();
    const found = await nextFreeTimes([bad(closed.id)]);
    expect(found.get(closed.id)).toMatchObject({ date: addDays(TODAY, 1), startMin: at(7), days: 1, startsOn: addDays(TODAY, 1) });
  });

  it("is for the activity asked: the card's own", async () => {
    clock();
    expect((await nextFreeTimes([{ venueId: twoSports.id, sport: "futsal" }])).get(twoSports.id)).toMatchObject({ days: 1, startMin: at(7), courtId: twoSports.courts.futsal, sport: "futsal" });
    expect((await nextFreeTimes([{ venueId: twoSports.id, sport: "badminton" }])).get(twoSports.id)).toMatchObject({ days: 0, startMin: at(11), courtId: twoSports.courts.badminton });
    // An activity the venue does not have: nothing to say.
    expect((await nextFreeTimes([{ venueId: open.id, sport: "squash" }])).get(open.id)).toBeNull();
  });

  it("is for the length asked, where the venue takes it", async () => {
    clock();
    expect((await nextFreeTimes([bad(booked.id)], { minutes: 120 })).get(booked.id)).toMatchObject({ startMin: at(12), endMin: at(14) });
    // Longer than any booking it takes: none.
    ok(await updatePolicy({ court: open.courts.badminton }, { maxLength: 120 }));
    expect((await nextFreeTimes([bad(open.id)], { minutes: 180 })).get(open.id)).toBeNull();
    ok(await updatePolicy({ court: open.courts.badminton }, { maxLength: null }));
  });

  it("goes by the venue's own date: just after its midnight it is already its tomorrow", async () => {
    // 01:30 on 3 March in Kuala Lumpur, still 2 March in UTC.
    clock(new Date("2027-03-02T17:30:00Z"));
    expect((await nextFreeTimes([bad(open.id)])).get(open.id)).toMatchObject({ date: TODAY, startMin: at(7), days: 0, startsOn: TODAY });
    await getDb().prepare("UPDATE venues SET time_zone = 'Asia/Kuching' WHERE id = ?").run(open.id);
    expect((await nextFreeTimes([bad(open.id)])).get(open.id)).toMatchObject({ date: TODAY, days: 0 });
    await getDb().prepare("UPDATE venues SET time_zone = NULL WHERE id = ?").run(open.id);
  });

  it("says nothing for a members-only or private venue, or one not open to customers", async () => {
    clock();
    const draft = await venue("Draft Hall");
    await getDb().prepare("UPDATE venues SET published_at = NULL WHERE id = ?").run(draft.id);
    const found = await nextFreeTimes([bad(club.id), bad(condo.id), bad(draft.id), bad(999_999)]);
    expect([...found.values()]).toEqual([null, null, null, null]);
  });

  it("is null when nothing is free in the week looked at: the card says View availability, never that there is none", async () => {
    clock();
    expect((await nextFreeTimes([bad(full.id), bad(open.id)])).get(full.id)).toBeNull();
  });

  it("answers for a page of cards with the same queries as for a few, and stops at its bounds", async () => {
    clock();
    const db = getDb();
    const count = async (read: () => Promise<unknown>) => {
      const spy = vi.spyOn(db, "prepare");
      const started = performance.now();
      await read();
      const queries = spy.mock.calls.length;
      spy.mockRestore();
      return { queries, ms: Math.round(performance.now() - started) };
    };
    const page: number[] = [];
    for (let i = 0; i < 12; i++) page.push((await venue(`Page Hall ${i}`)).id);
    const few = await count(() => nextFreeTimes(page.slice(0, 3).map(bad)));
    const many = await count(() => nextFreeTimes(page.map(bad)));
    expect(many.queries).toBe(few.queries);
    // Nothing free all week: a search a day, never more.
    const empty = await count(() => nextFreeTimes([bad(full.id)]));
    expect(empty.queries).toBeLessThanOrEqual(1 + NEXT_FREE_DAYS * (few.queries - 1));
    if (process.env.NEXT_FREE_MEASURE) console.log({ few, many, empty });

    // More cards than a page: the rest are not answered.
    const asks = [...page, ...page.map((id) => id + 100_000), ...page.map((id) => id + 200_000)].map(bad);
    expect((await nextFreeTimes(asks)).size).toBe(NEXT_FREE_MAX_VENUES);
    // Many activities, nothing free: the searches stop at their bound.
    const sports = ["badminton", "futsal", "tennis", "squash", "pickleball", "padel", "table_tennis", "volleyball", "basketball"];
    const spread = await count(() => nextFreeTimes(sports.map((sport, i) => ({ venueId: page[i], sport }))));
    expect(spread.queries).toBeLessThanOrEqual(1 + NEXT_FREE_MAX_SEARCHES * (few.queries - 1));
  });

  it("is one request for the cards of a page, public and never cached", async () => {
    clock();
    const res = await nextFreeRoute(new NextRequest(`http://localhost/api/venues/next-free?v=${open.id}:badminton&v=${closed.id}:badminton&v=${full.id}:badminton&minutes=60`));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { times: Record<string, { days: number; startMin: number } | null> };
    expect(body.times[String(open.id)]).toMatchObject({ days: 0, startMin: at(11) });
    expect(body.times[String(closed.id)]).toMatchObject({ days: 1 });
    expect(body.times[String(full.id)]).toBeNull();
    expect((await nextFreeRoute(new NextRequest("http://localhost/api/venues/next-free?v=nonsense"))).status).toBe(400);
    expect((await nextFreeRoute(new NextRequest(`http://localhost/api/venues/next-free?v=${open.id}:badminton&minutes=0`))).status).toBe(400);
  });
});
