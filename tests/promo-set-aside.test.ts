import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import path from "path";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { groupIntoBusiness } from "../src/lib/branches";
import { getDb } from "../src/lib/db";
import { setAsideNames } from "../src/lib/promo-names";
import { createCourt, createPromoCode, createVenue, getPromoCode } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as promosRoute from "../src/app/api/admin/promos/route";

/**
 * What staff see after migration 0413 set a code aside (B163, B223; the owner's decision D15 of 15 December 2026): beside
 * the code, at the branch where it is not the one found and at the branch that made it, which code customers there are
 * given and how many earlier bookings there keep its discount; never once the code no longer names that branch or holds
 * the name there; never to staff of another venue. Two codes of one name at a branch can no longer be made, so the
 * install's state before 0413 is made here with the reserving trigger held off, and migration 0506's record made by
 * replaying its SQL.
 */

await ensureBootstrapAdmin();
const ADMIN_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const base = { description: "Raya", kind: "percent" as const, value: 10, validFrom: todayISO(), validTo: addDays(todayISO(), 60), adminId: ADMIN_ID };
let north: number;
let south: number;
let east: number;
let lone: number;
let northRaya: number;
let southRaya: number;
let owner: string;
let n = 0;

const venue = async (name: string, phone: string) => {
  const v = await createVenue({ name, area: "Klang", address: `1 Jalan ${name}`, phone });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 30, peakRate: 30 });
  if (!c.ok) throw new Error(c.error);
  return v.venue.id;
};
const get = (venueId: number, cookie: string) =>
  promosRoute.GET(new NextRequest(`http://localhost/api/admin/promos?venueId=${venueId}`, { headers: { cookie, "x-forwarded-for": `10.88.0.${++n}` } }));

beforeAll(async () => {
  north = await venue("North", "0312340301");
  south = await venue("South", "0312340302");
  east = await venue("East", "0312340303");
  lone = await venue("Lone", "0312340304");
  const grouped = await groupIntoBusiness({ name: "Compass Sports", venueIds: [north, south, east] });
  if (!grouped.ok) throw new Error(grouped.error);
  const a = await createPromoCode({ ...base, venueId: north, code: "RAYA10", branchIds: [east] });
  const b = await createPromoCode({ ...base, venueId: south, code: "RAYA10" });
  if (!a.ok || !b.ok) throw new Error("promo");
  northRaya = a.promo.id;
  southRaya = b.promo.id;
  // Before names were reserved two managers could both name East: South's RAYA10 names East too.
  const db = getDb();
  await db.exec("ALTER TABLE promo_code_branches DISABLE TRIGGER promo_name_branch_changed");
  await db.prepare("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES (?, ?)").run(southRaya, east);
  await db.exec("ALTER TABLE promo_code_branches ENABLE TRIGGER promo_name_branch_changed");
  await db.exec(fs.readFileSync(path.join(__dirname, "..", "db", "migrations", "0506_promo_name_reconciliations.sql"), "utf8"));
  const made = await createAdmin({ name: "Owner", email: "set-aside-owner@example.my", password: "a long enough password", venueId: null, role: "manager" });
  if (!made.ok) throw new Error("admin");
  owner = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
});

describe("a code set aside at a branch by migration 0413", () => {
  it("is the one East does not give: customers there get North's", async () => {
    expect((await getPromoCode(east, "raya10"))?.id).toBe(northRaya);
    expect((await getPromoCode(south, "RAYA10"))?.id).toBe(southRaya);
  });

  it("is said beside the code, at East and at South, with the code East gives and its earlier uses there", async () => {
    const atEast = await setAsideNames(east);
    expect(atEast).toEqual([
      expect.objectContaining({ venueId: east, venueName: "East", code: "RAYA10", setAsidePromoId: southRaya, setAsideFrom: south, keptPromoId: northRaya, usesThere: 0 }),
    ]);
    expect(await setAsideNames(south)).toEqual(atEast);
    expect(await setAsideNames(north)).toEqual([]);
    const res = await get(east, owner);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { setAside: { setAsidePromoId: number }[]; promos: { id: number }[] };
    expect(body.setAside.map((x) => x.setAsidePromoId)).toEqual([southRaya]);
    expect(body.promos.map((p) => p.id).sort()).toEqual([northRaya, southRaya].sort());
  });

  it("is not shown to staff of another venue", async () => {
    const made = await createAdmin({ name: "Lone desk", email: "set-aside-lone@example.my", password: "a long enough password", venueId: lone, role: "manager" });
    if (!made.ok) throw new Error("admin");
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
    expect((await get(east, cookie)).status).toBe(403);
    expect(((await (await get(lone, cookie)).json()) as { setAside: unknown[] }).setAside).toEqual([]);
  });

  it("is no longer said once East is taken off North's code: South's is then the one East gives, and holds the name (B223)", async () => {
    await getDb().prepare("DELETE FROM promo_code_branches WHERE promo_id = ? AND venue_id = ?").run(northRaya, east);
    expect((await getPromoCode(east, "RAYA10"))?.id).toBe(southRaya);
    expect(await getDb().prepare("SELECT promo_id FROM promo_venue_names WHERE venue_id = ? AND code = 'RAYA10'").get(east)).toEqual({ promo_id: southRaya });
    expect(await setAsideNames(east)).toEqual([]);
    expect(await setAsideNames(south)).toEqual([]);
    // The record of what the upgrade did stays.
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM promo_name_reconciliations").get()) as { n: number }).n).toBe(1);
  });
});
