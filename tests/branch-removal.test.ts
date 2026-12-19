import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_MARKETPLACE = "on";
process.env.MYSENAM_GEOCODER = "off";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin, type Admin } from "../src/lib/admin-auth";
import { addBranch, submitApplication } from "../src/lib/applications";
import { HOLDS, SET_UP, branchHoldings } from "../src/lib/branch-removal";
import { createPlan } from "../src/lib/membership-plans";
import { createPassProduct } from "../src/lib/pass-products";
import { getDb } from "../src/lib/db";
import { foreignKeysByParent } from "../src/lib/drafts";
import { setWaiver } from "../src/lib/waivers";
import { adminCancelBooking, createBooking, createCourt, issuePass, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { DELETE as branchesDelete } from "../src/app/api/admin/branches/route";

/**
 * Removing a branch still being set up (ADR 0118): one that never went live and never sold anything nor holds anybody's
 * data goes, with what was set up there; anything else is refused, naming what it holds, and a live one is pointed to the
 * close-down. The business's manager's or the platform owner's; logged under the business.
 */

const today = todayISO("Asia/Kuala_Lumpur");
const pin = { lat: 3.15, lng: 101.6 };
let manager: Admin;
let live: number;
let asManager: string;
let asDesk: string;
let asBranchManager: string;
let asOwner: string;
let n = 0;

const remove = (cookie: string, venueId: number) =>
  branchesDelete(new NextRequest(`http://localhost/api/admin/branches?venueId=${venueId}`, { method: "DELETE", headers: { cookie } }));
const exists = async (venueId: number) => (await getDb().prepare("SELECT 1 FROM venues WHERE id = ?").get(venueId)) !== undefined;

async function draft(extra: { copyFrom?: number } = {}): Promise<number> {
  n++;
  manager = (await authenticateAdmin("ivy@branches.my", "a long enough password"))!;
  const made = await addBranch(manager, { name: `Draft ${n}`, area: "Cheras", address: `${n} Jalan Draf, Cheras`, phone: "0391110000", ...pin, ...extra });
  if (!made.ok) throw new Error(made.error);
  return made.venueId!;
}

async function court(venueId: number): Promise<number> {
  const c = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!c.ok) throw new Error(c.error);
  return c.court.id;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await getDb().prepare("SELECT id FROM admins WHERE venue_id IS NULL AND business_id IS NULL ORDER BY id LIMIT 1").get()) as { id: number };
  asOwner = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
  const applied = await submitApplication({
    businessName: "Ivy Courts", area: "Ampang", address: "1 Jalan Hidup, Ampang", venuePhone: "0342220000",
    contactName: "Ivy", email: "ivy@branches.my", password: "a long enough password", ...pin,
  });
  if (!applied.ok) throw new Error(applied.error);
  live = applied.application.venueId!;
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(live);
  await getDb().prepare("UPDATE venue_applications SET status = 'approved' WHERE venue_id = ?").run(live);
  manager = (await authenticateAdmin("ivy@branches.my", "a long enough password"))!;
  asManager = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.id)).token}`;
  const desk = await createAdmin({ name: "Dee Desk", email: "dee@branches.my", password: "desk-password-12", venueId: live, role: "desk" });
  const branchManager = await createAdmin({ name: "Bo Branch", email: "bo@branches.my", password: "branch-password-1", venueId: live, role: "manager" });
  if (!desk.ok || !branchManager.ok) throw new Error("staff");
  asDesk = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  asBranchManager = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(branchManager.admin.id)).token}`;
  // The live branch's set-up, for a draft to be started from.
  await court(live);
  await createPlan(live, { name: "Annual", months: 12, price: 300 });
  await createPassProduct(live, { name: "Ten hours", entries: 10, price: 150, validDays: 90 }, manager.id);
  await setWaiver(live, "I play at my own risk and follow the venue's rules at all times.");
});

describe("removing a branch still being set up", () => {
  it("removes one that sold nothing, with what was set up there and its own trying-out, and logs it under the business", async () => {
    const id = await draft({ copyFrom: live });
    const courtId = await court(id);
    // The set-up checklist's test booking, cancelled, no money on it.
    const tried = await createBooking({ courtId, date: addDays(today, 3), start: 10 * 60, end: 11 * 60, name: "Ivy (trying)", phone: "0123334444" });
    if (!tried.ok) throw new Error(tried.error);
    expect(await adminCancelBooking(tried.booking.code)).toMatchObject({ ok: true });
    expect(await branchHoldings(id)).toEqual({});
    const res = await remove(asManager, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, removed: { venueId: id, name: `Draft ${n}` } });
    expect(await exists(id)).toBe(false);
    expect(await getDb().prepare("SELECT 1 FROM courts WHERE venue_id = ?").get(id)).toBeUndefined();
    const logged = (await getDb()
      .prepare("SELECT business_id, detail FROM staff_actions WHERE action = 'venue.branch_removed'")
      .all()) as { business_id: number; detail: string }[];
    expect(logged).toEqual([{ business_id: manager.businessId, detail: expect.stringContaining(`Draft ${n}`) }]);
    // The live branch it was started from is untouched.
    expect(await exists(live)).toBe(true);
  });

  it("is refused for a draft with any sale: a booking paid for, a pass sold, a booking still standing", async () => {
    const paid = await draft();
    const paidCourt = await court(paid);
    const b = await createBooking({ courtId: paidCourt, date: addDays(today, 3), start: 10 * 60, end: 11 * 60, name: "Paying", phone: "0123335555" });
    if (!b.ok) throw new Error(b.error);
    await setPaymentStatus(b.booking.code, true, "cash");
    await adminCancelBooking(b.booking.code);
    const res = await remove(asManager, paid);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("BRANCH_HOLDS");
    expect(body.holds.bookings).toBeGreaterThan(0);
    expect(await exists(paid)).toBe(true);
    expect(await getDb().prepare("SELECT 1 FROM bookings WHERE code = ?").get(b.booking.code)).toBeTruthy();

    const passed = await draft();
    const sold = await issuePass({ venueId: passed, name: "5 hours", entries: 5, price: 80, holderName: "Pia", holderPhone: "0128880001", expiresOn: addDays(today, 60), adminId: manager.id });
    expect(sold.ok).toBe(true);
    const refused = await (await remove(asManager, passed)).json();
    expect(refused).toMatchObject({ code: "BRANCH_HOLDS", holds: { passes: 1 } });
    expect(await exists(passed)).toBe(true);

    const standing = await draft();
    const standingCourt = await court(standing);
    const kept = await createBooking({ courtId: standingCourt, date: addDays(today, 4), start: 10 * 60, end: 11 * 60, name: "Advance", phone: "0123336666" });
    if (!kept.ok) throw new Error(kept.error);
    expect(await (await remove(asManager, standing)).json()).toMatchObject({ code: "BRANCH_HOLDS", holds: { bookings: 1 } });
    // Its customer's data alone keeps it too.
    await adminCancelBooking(kept.booking.code);
    await getDb().prepare("INSERT INTO venue_blocked_phones (venue_id, phone_key, phone, reason) VALUES (?, '60120000009', '0120000009', 'abuse')").run(standing);
    expect(await branchHoldings(standing)).toEqual({ customers: 1 });
    // Clear the drafts for the next tests' cap.
    await getDb().prepare("DELETE FROM venue_blocked_phones WHERE venue_id = ?").run(standing);
    expect((await remove(asManager, standing)).status).toBe(200);
  });

  it("keeps a draft whose promo code is offered at another branch or has been used, whose removal would take them with it", async () => {
    const id = await draft();
    const db = getDb();
    const promo = (await db
      .prepare("INSERT INTO promo_codes (code, venue_id, description, kind, value, valid_from, valid_to) VALUES ('IVY10', ?, '10% off', 'percent', 10, ?, ?) RETURNING id")
      .get(id, today, addDays(today, 30))) as { id: number };
    // Its own code, offered only there: set-up, removed with it.
    expect(await branchHoldings(id)).toEqual({});
    // Offered at the live branch too: a live offer would go with the draft.
    await db.prepare("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES (?, ?)").run(promo.id, live);
    expect(await (await remove(asManager, id)).json()).toMatchObject({ code: "BRANCH_HOLDS", holds: { promotions: 1 } });
    expect(await exists(id)).toBe(true);
    // Used once on a booking at the live branch: the record of that discount would go too.
    await db.prepare("DELETE FROM promo_code_branches WHERE promo_id = ? AND venue_id = ?").run(promo.id, live);
    const liveCourt = (await db.prepare("SELECT id FROM courts WHERE venue_id = ? ORDER BY id LIMIT 1").get(live)) as { id: number };
    const used = await createBooking({ courtId: liveCourt.id, date: addDays(today, 5), start: 10 * 60, end: 11 * 60, name: "Promo", phone: "0123337777" });
    if (!used.ok) throw new Error(used.error);
    await db.prepare("INSERT INTO promo_uses (promo_id, booking_id, discount) VALUES (?, ?, 2)").run(promo.id, used.booking.id);
    expect(await branchHoldings(id)).toEqual({ promotions: 1 });
    expect(await getDb().prepare("SELECT 1 FROM promo_uses WHERE booking_id = ?").get(used.booking.id)).toBeTruthy();
    // Clear it for the next tests' cap.
    await db.prepare("DELETE FROM promo_uses WHERE promo_id = ?").run(promo.id);
    await adminCancelBooking(used.booking.code);
    expect((await remove(asManager, id)).status).toBe(200);
  });

  it("points a live branch to the close-down, and keeps a business's only branch", async () => {
    const res = await remove(asManager, live);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("BRANCH_LIVE");
    expect(body.error).toMatch(/close-down/);
    const alone = await submitApplication({
      businessName: "Lone Hall", area: "Klang", address: "2 Jalan Sendiri, Klang", venuePhone: "0333330000",
      contactName: "Lee", email: "lee@alone.my", password: "a long enough password", lat: 3.04, lng: 101.45,
    });
    if (!alone.ok) throw new Error(alone.error);
    const loneManager = (await authenticateAdmin("lee@alone.my", "a long enough password"))!;
    const asLone = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(loneManager.id)).token}`;
    expect(await (await remove(asLone, alone.application.venueId!)).json()).toMatchObject({ code: "BRANCH_ONLY_ONE" });
    // Nor may that manager remove another business's draft.
    const other = await draft();
    expect((await remove(asLone, other)).status).toBe(403);
    expect(await exists(other)).toBe(true);
  });

  it("is the business manager's or the platform owner's: the desk and a branch's own manager are turned away", async () => {
    const id = await draft();
    const desk = await remove(asDesk, id);
    expect(desk.status).toBe(403);
    expect((await desk.json()).code).toBe("MANAGER_ONLY");
    const branchManager = await remove(asBranchManager, id);
    expect(branchManager.status).toBe(403);
    expect((await branchManager.json()).code).toBe("BRANCH_NOT_YOURS");
    expect(await exists(id)).toBe(true);
    expect((await remove(asOwner, id)).status).toBe(200);
    expect(await exists(id)).toBe(false);
  });

  it("classifies every foreign key into venues and courts as set-up or as something sold or somebody's", async () => {
    const byParent = await foreignKeysByParent();
    const keys = ["venues", "courts"].flatMap((p) => (byParent.get(p) ?? []).map((fk) => `${fk.child.replace(/"/g, "")}.${fk.column.replace(/"/g, "")}`));
    // A new table pointing at a venue or a court keeps every branch until it is put in one of the two lists.
    expect(keys.filter((k) => !SET_UP.has(k) && !(k in HOLDS)).sort()).toEqual([]);
    expect(keys.filter((k) => SET_UP.has(k) && k in HOLDS)).toEqual([]);
  });
});
