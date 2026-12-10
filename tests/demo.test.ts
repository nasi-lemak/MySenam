import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import {
  demoState,
  hasRealBookings,
  hasTradingHistory,
  refreshDemoData,
  seedDemoData,
} from "../src/lib/demo";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { DEMO_WAIVER } from "../src/lib/demo";
import { currentWaiver } from "../src/lib/waivers";
import { rulesForCourts } from "../src/lib/launch-windows";
import { policyFor } from "../src/lib/booking-policy";
import { listPassProducts } from "../src/lib/pass-products";
import { listPlans } from "../src/lib/membership-plans";

let adminId: number;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = (await listAdmins())[0].id;
});

const count = async (sql: string, ...args: unknown[]) =>
  (await getDb().prepare(sql).get(...args) as { n: number }).n;

/**
 * Writing a month of bookings into PGlite takes about 25 seconds on its own,
 * close to the suite's 30-second default, and more with every other file
 * running beside it.
 */
const SEEDING = 120_000;

describe("filling an empty install", () => {
  it("writes a fortnight either side of today", async () => {
    expect(await hasTradingHistory()).toBe(false);

    const result = await seedDemoData({ adminId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.bookings).toBeGreaterThan(40);
    expect(result.cancelled).toBeGreaterThan(0);
    expect(result.noShows).toBeGreaterThan(0);
    expect(result.classes).toBeGreaterThan(0);
    expect(result.extras.length).toBeGreaterThan(3);
    // Every optional step was made, so none is reported as not made.
    expect(result.failed).toEqual([]);

    const today = todayISO();
    // Both directions, so the reports tab and the day list both have something.
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE date < ?", today)).toBeGreaterThan(10);
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE date > ?", today)).toBeGreaterThan(10);
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE date > ?", addDays(today, 20))).toBe(0);
  }, SEEDING);

  it("fills every screen a newcomer would open", async () => {
    expect(await count("SELECT COUNT(*) AS n FROM check_ins")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM classes")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE class_id IS NOT NULL")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM passes")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM memberships")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM promo_codes")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM wallet_entries")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM blocks")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM venue_closures")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM inductions")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM users")).toBeGreaterThan(0);
  });

  it("files each class under the activity it teaches, with its level", async () => {
    const rows = (await getDb()
      .prepare("SELECT DISTINCT cl.name, c.sport, cl.level FROM classes cl JOIN courts c ON c.id = cl.court_id ORDER BY cl.name")
      .all()) as { name: string; sport: string; level: string | null }[];
    expect(rows).toEqual([
      { name: "Beginner badminton drills", sport: "badminton", level: "beginner" },
      { name: "Beginner strength circuit", sport: "gym", level: "beginner" },
    ]);
  });

  it("sets up how the starter venues' activities are usually sold, where the product supports it", async () => {
    const venues = await listVenues();
    const lakeside = venues.find((v) => v.courts.some((c) => c.sport === "kayak"))!;
    const kayak = lakeside.courts.find((c) => c.sport === "kayak")!;
    // Kayak hire: a waiver to agree to, and a daily launch window.
    expect((await currentWaiver(lakeside.id))?.text).toBe(DEMO_WAIVER);
    const rules = (await rulesForCourts([kayak.id])).get(kayak.id) ?? [];
    expect(rules.map((r) => [r.source, r.strength, r.weekly?.every((d) => d?.from === 480 && d?.to === 1080)])).toEqual([["weekly", "advisory", true]]);
    // A gym floor: walk-in entry at a counter price, a day pass and a monthly plan that lets members in with no booking.
    const arena = venues[0];
    const gym = arena.courts.find((c) => c.sport === "gym")!;
    expect(await policyFor(gym)).toMatchObject({ entryMode: true, entryPrice: 12 });
    expect((await listPassProducts(arena.id)).filter((p) => p.dayPass).map((p) => [p.name, p.sport, p.price])).toEqual([["Gym day pass", "gym", 15]]);
    expect((await listPlans(arena.id)).map((p) => [p.name, p.months, p.price, p.admitsEntry])).toEqual([["Gym monthly", 1, 120, true]]);
    // Nothing invented where the product has no such setting: no resource made for the pool's lanes.
    expect(await count("SELECT COUNT(*) AS n FROM courts WHERE sport = 'swimming'")).toBe(1);
  });

  it("never sells the same hour twice, however it was written", async () => {
    // No two active claims overlap on one space.
    const clashes = await count(`
      SELECT COUNT(*) AS n FROM claims a JOIN claims b
        ON a.space_id = b.space_id AND a.id < b.id AND a.occupied && b.occupied
       WHERE a.active AND b.active
    `);
    expect(clashes).toBe(0);
    // And nothing was sold above a shared resource's capacity at any moment it starts.
    const over = await count(`
      SELECT COUNT(*) AS n FROM claims a JOIN courts c ON c.id = a.court_id
       WHERE a.active AND a.space_id IS NULL
         AND (SELECT SUM(b.places) FROM claims b
               WHERE b.court_id = a.court_id AND b.active AND b.space_id IS NULL AND b.occupied @> lower(a.occupied)) > c.capacity
    `);
    expect(over).toBe(0);
  });

  it("prices every booking the way the venue would have", async () => {
    const wrong = await count("SELECT COUNT(*) AS n FROM bookings WHERE total_price <= 0");
    expect(wrong).toBe(0);
    // Evenings cost more than mornings on the same court.
    const court = (await listVenues())[0].courts[0].id;
    const evening = await getDb()
      .prepare("SELECT total_price AS p FROM bookings WHERE court_id = ? AND start_min >= 19 * 60 LIMIT 1")
      .get(court) as { p: number } | undefined;
    const morning = await getDb()
      .prepare("SELECT total_price AS p FROM bookings WHERE court_id = ? AND start_min <= 10 * 60 LIMIT 1")
      .get(court) as { p: number } | undefined;
    if (evening && morning) expect(evening.p).toBeGreaterThanOrEqual(morning.p);
  });

  it("leaves no cancelled booking holding a court", async () => {
    const held = await count(`
      SELECT COUNT(*) AS n FROM claims s
      JOIN bookings b ON b.id = s.booking_id
      WHERE b.status = 'cancelled' AND s.active
    `);
    expect(held).toBe(0);
  });

  it("refuses to run a second time, because that install now trades", async () => {
    expect(await hasTradingHistory()).toBe(true);
    const again = await seedDemoData({ adminId });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toContain("already taken bookings");
  });
});

describe("moving an aged demo onto today", () => {
  it("knows the demo is here and when it runs out", async () => {
    const state = await demoState();
    expect(state.seeded).toBe(true);
    expect(state.empty).toBe(false);
    expect(state.seededOn).toBe(todayISO());
    expect(state.runsTo).toBe(addDays(todayISO(), 10));
    // Written today, so it has not aged out yet.
    expect(state.stale).toBe(false);
    expect(state.refreshable).toBe(true);
  });

  it("marks everything it invented, and nothing else", async () => {
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE demo = 0")).toBe(0);
    expect(await hasRealBookings()).toBe(false);
  });

  it("rewrites the fortnight without touching the venues or the staff", async () => {
    const bookingsBefore = await count("SELECT COUNT(*) AS n FROM bookings");
    const venuesBefore = (await listVenues()).length;
    const courtsBefore = await count("SELECT COUNT(*) AS n FROM courts");
    const adminsBefore = await count("SELECT COUNT(*) AS n FROM admins");

    const again = await refreshDemoData({ adminId });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.bookings).toBeGreaterThan(40);

    expect((await listVenues()).length).toBe(venuesBefore);
    expect(await count("SELECT COUNT(*) AS n FROM courts")).toBe(courtsBefore);
    expect(await count("SELECT COUNT(*) AS n FROM admins")).toBe(adminsBefore);
    // One fortnight, not two piled on each other. The seed is deterministic
    // for a given day, so the same day rewritten is the same size exactly.
    expect(await count("SELECT COUNT(*) AS n FROM bookings")).toBe(bookingsBefore);
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE demo = 0")).toBe(0);
    // What it set up for selling is kept as it was, not made twice.
    expect(await count("SELECT COUNT(*) AS n FROM pass_products")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM membership_plans")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM launch_rules")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM venue_waivers")).toBe(1);
    expect(again.failed).toEqual([]);
  }, SEEDING);

  it("is withdrawn for good once a real customer books", async () => {
    const court = (await listVenues())[0].courts[0];
    // Past the demo's forward window, but inside what the venue will sell.
    const made = await createBooking({
      courtId: court.id,
      date: addDays(todayISO(), 12),
      hours: [11],
      name: "Real Customer",
      phone: "0123456789",
    });
    expect(made.ok).toBe(true);

    expect(await hasRealBookings()).toBe(true);
    expect((await demoState()).refreshable).toBe(false);

    const refused = await refreshDemoData({ adminId });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain("real booking");
    // And the real booking is still there.
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE demo = 0")).toBe(1);
  });
});
