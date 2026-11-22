import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { platformOverview, type OverviewVenue } from "../src/lib/platform-overview";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET } from "../src/app/api/admin/platform-overview/route";

/**
 * The platform overview (the team's decisions of 23 November 2026; lib/platform-overview.ts): every venue with its status,
 * bookings made in 7 and 30 days, staff last seen, open support cases, and the two 14-day flags. Counts only, for the
 * platform owner only.
 */

let busy: number;
let quiet: number;
let draft: number;
let suspended: number;
let ownerCookie: string;
let deskCookie: string;

async function venueWithCourt(name: string): Promise<{ venueId: number; courtId: number }> {
  const v = await createVenue({ name, area: "Shah Alam", address: "1 Jalan Ujian", phone: "0355551234" });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!c.ok) throw new Error(JSON.stringify(c));
  return { venueId: v.venue.id, courtId: c.court.id };
}

let bookingN = 0;
async function bookingMade(courtId: number, daysAgo: number, mark: { test?: boolean; demo?: boolean } = {}): Promise<void> {
  bookingN++;
  const b = await createBooking({
    courtId,
    date: addDays(todayISO(), 2 + (bookingN % 20)),
    hours: [8 + (bookingN % 12)],
    name: "Secret Customer",
    phone: "0129998877",
    email: "secret.customer@example.my",
  });
  if (!b.ok) throw new Error(JSON.stringify(b));
  await getDb()
    .prepare(`UPDATE bookings SET created_at = datetime('now', ?), test = ?, demo = ? WHERE id = ?`)
    .run(`-${daysAgo} days`, !!mark.test, mark.demo ? 1 : 0, b.booking.id);
}

const row = (all: OverviewVenue[], id: number) => all.find((v) => v.id === id)!;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;

  const a = await venueWithCourt("Busy Hall");
  busy = a.venueId;
  await bookingMade(a.courtId, 1);
  await bookingMade(a.courtId, 3);
  await bookingMade(a.courtId, 10);
  await bookingMade(a.courtId, 25);
  await bookingMade(a.courtId, 40); // too old for either count
  await bookingMade(a.courtId, 2, { test: true }); // a test: not counted
  await bookingMade(a.courtId, 2, { demo: true }); // the demo's: not counted

  const b = await venueWithCourt("Quiet Hall");
  quiet = b.venueId;
  await bookingMade(b.courtId, 20);

  draft = (await venueWithCourt("Draft Hall")).venueId;
  suspended = (await venueWithCourt("Suspended Hall")).venueId;
  const db = getDb();
  await db.prepare("UPDATE venues SET published_at = datetime('now', '-60 days'), suspended_at = NULL WHERE id IN (?, ?)").run(busy, quiet);
  await db.prepare("UPDATE venues SET published_at = NULL WHERE id = ?").run(draft);
  await db.prepare("UPDATE venues SET published_at = datetime('now', '-90 days'), suspended_at = datetime('now', '-5 days') WHERE id = ?").run(suspended);

  // Busy Hall's desk was in yesterday; Quiet Hall's manager three weeks ago.
  const desk = await createAdmin({ name: "Busy Desk", email: "busy.desk@example.my", password: "desk-password-123", venueId: busy, role: "desk" });
  if (!desk.ok) throw new Error(desk.error);
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  await db.prepare("UPDATE admins SET last_seen_at = datetime('now', '-1 days') WHERE id = ?").run(desk.admin.id);
  const away = await createAdmin({ name: "Away Manager", email: "away.manager@example.my", password: "desk-password-123", venueId: quiet });
  if (!away.ok) throw new Error(away.error);
  await db.prepare("UPDATE admins SET last_seen_at = datetime('now', '-21 days') WHERE id = ?").run(away.admin.id);

  // Two cases not closed about Busy Hall, one closed.
  for (const status of ["open", "waiting", "closed"])
    await db
      .prepare(`INSERT INTO support_cases (topic, message, email, venue_id, status, closed_at) VALUES ('app', 'x', 'a@example.my', ?, ?, ${status === "closed" ? "now()" : "NULL"})`)
      .run(busy, status);
});

describe("the platform overview", () => {
  it("says each venue's status", async () => {
    const all = await platformOverview();
    expect(row(all, busy).status).toBe("live");
    expect(row(all, draft).status).toBe("draft");
    expect(row(all, suspended).status).toBe("suspended");
  });

  it("counts bookings made in the last 7 and 30 days, leaving out tests and the demo's", async () => {
    const all = await platformOverview();
    expect(row(all, busy)).toMatchObject({ bookings7: 2, bookings30: 4 });
    expect(row(all, quiet)).toMatchObject({ bookings7: 0, bookings30: 1 });
  });

  it("flags a live venue with no booking in 14 days, and one whose staff have not signed in for 14", async () => {
    const all = await platformOverview();
    expect(row(all, busy)).toMatchObject({ quietLive: false, staffAway: false });
    expect(row(all, quiet)).toMatchObject({ quietLive: true, staffAway: true });
    expect(row(all, quiet).staffLastSeen).not.toBeNull();
    // A draft is not flagged as quiet (it is not live), but nobody has signed in there at all.
    expect(row(all, draft)).toMatchObject({ quietLive: false, staffAway: true, staffLastSeen: null });
  });

  it("does not call a venue quiet in its first 14 days live", async () => {
    const db = getDb();
    await db.prepare("UPDATE venues SET published_at = datetime('now', '-3 days') WHERE id = ?").run(quiet);
    expect(row(await platformOverview(), quiet)).toMatchObject({ status: "live", quietLive: false });
    await db.prepare("UPDATE venues SET published_at = datetime('now', '-60 days') WHERE id = ?").run(quiet);
    expect(row(await platformOverview(), quiet)).toMatchObject({ quietLive: true });
  });

  it("counts a business manager as the venue's staff", async () => {
    const biz = (await getDb().prepare("INSERT INTO businesses (name) VALUES ('Away Group') RETURNING id").get()) as { id: number };
    await getDb().prepare("UPDATE venues SET business_id = ? WHERE id = ?").run(biz.id, suspended);
    const m = await createAdmin({ name: "Group Manager", email: "group.manager@example.my", password: "desk-password-123", venueId: null, businessId: biz.id });
    if (!m.ok) throw new Error(m.error);
    await getDb().prepare("UPDATE admins SET last_seen_at = datetime('now', '-2 days') WHERE id = ?").run(m.admin.id);
    const all = await platformOverview();
    expect(row(all, suspended)).toMatchObject({ staffAway: false, businessName: "Away Group" });
  });

  it("counts the support cases about each venue that are not closed", async () => {
    const all = await platformOverview();
    expect(row(all, busy).openCases).toBe(2);
    expect(row(all, quiet).openCases).toBe(0);
  });

  it("is the platform owner's alone, and names no customer", async () => {
    expect((await GET(new NextRequest("http://localhost/api/admin/platform-overview"))).status).toBe(401);
    expect((await GET(new NextRequest("http://localhost/api/admin/platform-overview", { headers: { cookie: deskCookie } }))).status).toBe(403);
    const res = await GET(new NextRequest("http://localhost/api/admin/platform-overview", { headers: { cookie: ownerCookie } }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text).quietDays).toBe(14);
    expect(text).not.toContain("Secret Customer");
    expect(text).not.toContain("secret.customer");
    expect(text).not.toContain("0129998877");
  });
});
