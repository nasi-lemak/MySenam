import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { groupIntoBusiness } from "../src/lib/branches";
import { getDb } from "../src/lib/db";
import { authenticateAdmin, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { applyPromo, createBooking, createCourt, createPromoCode, createVenue, getPromoCode, listPromoCodes, quotePromo } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * A code good at other branches of the same business (brief 9c; docs/features/pricing.md#promo-codes): named when it
 * is made, found and claimed at each branch named through the one calculation, never at a venue outside the business
 * or a branch not named; one name per venue it covers; its uses counted across them.
 */

await ensureBootstrapAdmin();
const ADMIN_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const day = (n: number) => addDays(todayISO(), n);
const court: Record<number, number> = {};
let north: number;
let south: number;
let east: number;
let outside: number;

async function venueWithCourt(name: string, phone: string) {
  const v = await createVenue({ name, area: "Klang", address: `3 Jalan ${name}`, phone, openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 30, peakRate: 30 });
  if (!c.ok) throw new Error(c.error);
  court[v.venue.id] = c.court.id;
  return v.venue.id;
}

const base = { description: "Opening month", kind: "percent" as const, value: 10, validFrom: todayISO(), validTo: day(60), adminId: ADMIN_ID };

beforeAll(async () => {
  north = await venueWithCourt("North", "0312340201");
  south = await venueWithCourt("South", "0312340202");
  east = await venueWithCourt("East", "0312340203");
  outside = await venueWithCourt("Outside", "0312340204");
  const grouped = await groupIntoBusiness({ name: "Compass Sports", venueIds: [north, south, east] });
  if (!grouped.ok) throw new Error(grouped.error);
});

describe("a code for several branches", () => {
  it("is made naming other branches of the business, never another business's venue or itself", async () => {
    const made = await createPromoCode({ ...base, venueId: north, code: "OPEN10", branchIds: [south] });
    if (!made.ok) throw new Error(made.error);
    expect(made.promo.branches).toEqual([{ id: south, name: "South" }]);
    expect(await createPromoCode({ ...base, venueId: north, code: "OUT10", branchIds: [outside] })).toMatchObject({ ok: false, error: "A code can cover only branches of the same business." });
    expect(await createPromoCode({ ...base, venueId: north, code: "SELF10", branchIds: [north] })).toMatchObject({ ok: false });
  });

  it("is found, quoted and claimed at a branch it names, through the same calculation", async () => {
    expect((await getPromoCode(south, "open10"))?.venueId).toBe(north);
    const quoted = await quotePromo({ venueId: south, code: "OPEN10", sport: "badminton", date: day(3), hours: 1, startMin: 600, endMin: 660, price: 30 });
    expect(quoted).toMatchObject({ ok: true, discount: 3 });
    const b = await createBooking({ courtId: court[south], date: day(3), hours: [10], name: "Branch Guest", phone: "0172220001" });
    if (!b.ok) throw new Error(b.error);
    expect(await applyPromo(b.booking.id, "OPEN10")).toMatchObject({ ok: true, discount: 3, newTotal: 27 });
    // Its uses count across the branches.
    expect((await getPromoCode(north, "OPEN10"))?.used).toBe(1);
  });

  it("is not good at a branch it does not name, nor outside the business", async () => {
    expect(await getPromoCode(east, "OPEN10")).toBeNull();
    expect(await getPromoCode(outside, "OPEN10")).toBeNull();
    const b = await createBooking({ courtId: court[east], date: day(4), hours: [10], name: "Branch Guest", phone: "0172220002" });
    if (!b.ok) throw new Error(b.error);
    expect(await applyPromo(b.booking.id, "OPEN10")).toMatchObject({ ok: false, error: "That code is not valid at this venue." });
  });

  it("keeps one code by a name at each venue it covers", async () => {
    // South already has OPEN10 through North's code.
    expect(await createPromoCode({ ...base, venueId: south, code: "OPEN10" })).toMatchObject({ ok: false, error: "OPEN10 already exists at this venue." });
    const east10 = await createPromoCode({ ...base, venueId: east, code: "EAST10" });
    expect(east10.ok).toBe(true);
    expect(await createPromoCode({ ...base, venueId: north, code: "EAST10", branchIds: [east] })).toMatchObject({ ok: false, error: "EAST10 already exists at another branch it would cover." });
    // A venue outside the business may have its own code by the same name.
    expect((await createPromoCode({ ...base, venueId: outside, code: "OPEN10" })).ok).toBe(true);
  });

  it("reserves overlapping branch names atomically for racing managers (B163)", async () => {
    const attempts = await Promise.all([
      createPromoCode({ ...base, venueId: north, code: "RACE10", branchIds: [east] }),
      createPromoCode({ ...base, venueId: south, code: "race10", branchIds: [east] }),
    ]);
    expect(attempts.filter(x => x.ok)).toHaveLength(1);
    expect(attempts.filter(x => !x.ok)).toHaveLength(1);
    const db = getDb();
    const codes = await db.prepare("SELECT id, venue_id FROM promo_codes WHERE upper(code) = ?").all("RACE10") as { id: number; venue_id: number }[];
    expect(codes).toHaveLength(1);
    const reserved = await db.prepare("SELECT venue_id FROM promo_venue_names WHERE code = ? ORDER BY venue_id").all("RACE10") as { venue_id: number }[];
    expect(reserved.map(r => Number(r.venue_id))).toEqual([codes[0].venue_id, east].sort((a, b) => a - b));
    expect((await getPromoCode(east, "race10"))?.id).toBe(codes[0].id);
    // Even a writer bypassing the application check cannot attach an
    // existing same-name promotion to the already reserved venue.
    const independent = await createPromoCode({ ...base, venueId: outside, code: "RACE10" });
    if (!independent.ok) throw new Error(independent.error);
    await expect(db.prepare("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES (?, ?)").run(independent.promo.id, east)).rejects.toThrow();
    expect(await getPromoCode(east, "RACE10")).toMatchObject({ id: codes[0].id });
  });

  it("is listed at each branch it covers, saying whose it is", async () => {
    const atSouth = await listPromoCodes(south);
    expect(atSouth.map((p) => [p.code, p.venueName])).toContainEqual(["OPEN10", "North"]);
    expect((await listPromoCodes(east)).map((p) => p.code)).not.toContain("OPEN10");
  });
});
