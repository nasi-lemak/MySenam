import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_MARKETPLACE = "on";

import { NextRequest } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  createAdmin,
  createAdminSession,
  ensureBootstrapAdmin,
  getAdminByToken,
  listAdmins,
  type Admin,
} from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { groupIntoBusiness } from "../src/lib/branches";
import { getDb } from "../src/lib/db";
import { region } from "../src/lib/region";
import { venueCreditLiability, venueReport } from "../src/lib/reports";
import { ALL_BRANCHES, MAX_BRANCHES, addBranches, branchesCsv, branchesToReport, businessReport } from "../src/lib/business-reports";
import { journalTotals } from "../src/lib/accounting";
import { createBooking, createCourt, createVenue, setPaymentStatus, topUpWallet } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * All of a business's branches at once (docs/features/reporting.md#all-branches-at-once): an owner of a badminton
 * hall, a futsal centre and a gym reads the month in one place. Each branch's column is its own report, the total is
 * those added, and nobody whose account covers one branch sees another.
 */

const FROM = () => addDays(todayISO(), 1);
const TO = () => addDays(todayISO(), 7);

let owner: Admin;
let manager: Admin;
let branchManager: Admin;
let desk: Admin;
let otherManager: Admin;
let businessId: number;
let otherBusinessId: number;
let hall: number;
let futsal: number;
let gym: number;
let elsewhere: number;
let n = 0;

async function venue(name: string): Promise<number> {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `${++n} Jalan Cawangan`, phone: "+60 3-2222 2222", openHour: 8, closeHour: 22 });
  if (!v.ok) throw new Error(v.error);
  return v.venue.id;
}

async function court(venueId: number, sport: string, capacity?: number): Promise<number> {
  const c = await createCourt({ venueId, name: `${sport} ${++n}`, sport: sport as "badminton", offPeakRate: 20, peakRate: 30, capacity });
  if (!c.ok) throw new Error(c.error);
  return c.court.id;
}

async function book(courtId: number, day: number, hours: number[], paid: boolean, players?: number) {
  const made = await createBooking({ courtId, date: addDays(FROM(), day), hours, name: "Player", phone: `01912${String(++n).padStart(5, "0")}`, players });
  if (!made.ok) throw new Error(made.error);
  if (paid) await setPaymentStatus(made.booking.code, true, "cash");
  return made.booking;
}

/** The admin as a fresh request would see them, branches and all. */
const reload = async (admin: Admin) => (await getAdminByToken((await createAdminSession(admin.id)).token))!;
const cookieFor = async (admin: Admin) => `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.id)).token}`;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;

  hall = await venue("Dewan Badminton Seri");
  futsal = await venue("Futsal Seri");
  gym = await venue("Gim Seri");
  elsewhere = await venue("Another Company's Court");

  const make = async (email: string, venueId: number, role: "manager" | "desk" = "manager") => {
    const made = await createAdmin({ name: email, email, password: "a-long-password-1", venueId, role });
    if (!made.ok) throw new Error(made.error);
    return made.admin;
  };
  const future = await make("seri-boss@example.my", hall);
  branchManager = await make("seri-hall@example.my", hall);
  desk = await make("seri-desk@example.my", hall, "desk");
  const grouped = await groupIntoBusiness({ name: "Seri Sports", venueIds: [hall, futsal, gym], managerIds: [future.id] });
  if (!grouped.ok) throw new Error(grouped.error);
  businessId = grouped.businessId;
  manager = await reload(future);
  branchManager = await reload(branchManager);
  desk = await reload(desk);

  const theirs = await make("other-boss@example.my", elsewhere);
  const other = await groupIntoBusiness({ name: "Another Company", venueIds: [elsewhere], managerIds: [theirs.id] });
  if (!other.ok) throw new Error(other.error);
  otherBusinessId = other.businessId;
  otherManager = await reload(theirs);

  // A month's trade at each: courts sold and paid, some still owed, a gym floor sold by the place.
  const badminton = await court(hall, "badminton");
  const pitch = await court(futsal, "futsal");
  const floor = await court(gym, "gym", 10);
  await book(badminton, 0, [9, 10], true);
  await book(badminton, 1, [18], false);
  await book(pitch, 0, [20, 21], true);
  await book(pitch, 2, [19], false);
  await book(floor, 1, [7 + 3], true, 3);
  await book(await court(elsewhere, "badminton"), 0, [9], true);

  // Stored credit bought at the hall: the business's, spendable at every branch.
  const made = await registerUser({ name: "Aina", email: "aina-seri@example.com", phone: "0191239999", password: "correct horse battery" });
  if (!made.ok) throw new Error(made.error);
  expect((await topUpWallet({ userId: made.user.id, amount: 80, adminId: manager.id, venueId: hall })).ok).toBe(true);
});

describe("who may see all of a business's branches together", () => {
  it("a business manager sees their own business, all three branches", async () => {
    const reach = await branchesToReport(manager, null);
    expect(reach.ok && reach.business.id).toBe(businessId);
    expect(reach.ok && reach.business.branches.map((b) => b.id).sort()).toEqual([hall, futsal, gym].sort());
    // Naming their own is the same; naming another business is refused.
    expect((await branchesToReport(manager, businessId)).ok).toBe(true);
    expect(await branchesToReport(manager, otherBusinessId)).toMatchObject({ ok: false, status: 403 });
  });

  it("a branch's own manager and front desk are refused, whichever business they name", async () => {
    for (const who of [branchManager, desk])
      for (const asked of [null, businessId, otherBusinessId]) expect(await branchesToReport(who, asked)).toMatchObject({ ok: false, status: 403 });
  });

  it("the platform owner chooses one business, and sees that business's branches only", async () => {
    expect(await branchesToReport(owner, null)).toMatchObject({ ok: false, status: 400 });
    const mine = await branchesToReport(owner, businessId);
    expect(mine.ok && mine.business.branches.map((b) => b.id).sort()).toEqual([hall, futsal, gym].sort());
    const theirs = await branchesToReport(owner, otherBusinessId);
    expect(theirs.ok && theirs.business.branches.map((b) => b.id)).toEqual([elsewhere]);
    expect(await branchesToReport(owner, 999_999)).toMatchObject({ ok: false, status: 404 });
  });

  it(`is refused past ${MAX_BRANCHES} branches, saying to choose a branch`, async () => {
    const many: number[] = [];
    for (let i = 0; i <= MAX_BRANCHES; i++) many.push(await venue(`Chain ${i}`));
    const chain = await groupIntoBusiness({ name: "Big Chain", venueIds: many });
    if (!chain.ok) throw new Error(chain.error);
    const reach = await branchesToReport(owner, chain.businessId);
    expect(reach).toMatchObject({ ok: false, status: 400 });
    expect(!reach.ok && reach.error).toContain("Choose a branch");
  });
});

describe("the report of all branches", () => {
  it("shows each branch as its own report does, and totals that are the branches' figures added", async () => {
    const reach = await branchesToReport(manager, null);
    if (!reach.ok) throw new Error(reach.error);
    const report = await businessReport(reach.business, FROM(), TO());
    expect(report.branches.map((b) => b.report.venueId).sort()).toEqual([hall, futsal, gym].sort());

    // Each column is that branch's own report, exactly what choosing the branch alone shows.
    for (const column of report.branches) expect(column.report).toEqual(await venueReport(column.report.venueId, FROM(), TO()));

    const sum = (pick: (r: (typeof report.branches)[number]["report"]) => number) =>
      Math.round(report.branches.reduce((s, b) => s + pick(b.report), 0) * 100) / 100;
    const { total } = report;
    expect(total.bookings.confirmed).toBe(5);
    expect(total.bookings.confirmed).toBe(sum((r) => r.bookings.confirmed));
    expect(total.bookings.hours).toBe(sum((r) => r.bookings.hours));
    expect(total.revenue.expected).toBe(sum((r) => r.revenue.expected));
    expect(total.revenue.collected).toBe(sum((r) => r.revenue.collected));
    expect(total.revenue.collected).toBeGreaterThan(0);
    expect(total.revenue.outstanding).toBe(sum((r) => r.revenue.outstanding));
    expect(total.revenue.outstanding).toBeGreaterThan(0);
    expect(total.counterSales.total).toBe(sum((r) => r.counterSales.total));
    for (const via of total.collectedBy)
      expect(via.amount).toBe(sum((r) => r.collectedBy.find((c) => c.via === via.via)?.amount ?? 0));
    expect(total.collectedBy.reduce((s, c) => s + c.amount, 0)).toBeCloseTo(total.revenue.collected, 2);
    // Hours added, and the share from the added hours: never an average of the branches' percentages.
    expect(total.utilisation.courts.soldHours).toBe(sum((r) => r.utilisation.courts.soldHours));
    expect(total.utilisation.courts.sellableHours).toBe(sum((r) => r.utilisation.courts.sellableHours));
    expect(total.utilisation.courts.percent).toBeCloseTo(total.utilisation.courts.soldHours / total.utilisation.courts.sellableHours, 10);
    expect(total.utilisation.shared.soldHours).toBe(sum((r) => r.utilisation.shared.soldHours));
    expect(total.utilisation.shared.soldHours).toBe(3);
    // The week's grid: every cell the branches' cells added.
    const cells = (r: (typeof report.branches)[number]["report"]) => r.byWeekdayHour.reduce((s, c) => s + c.openHours, 0);
    expect(total.byWeekdayHour.reduce((s, c) => s + c.openHours, 0)).toBeCloseTo(sum(cells), 6);
    // By activity: one line per sport, its figures the branches' added.
    expect(total.bySport.map((s) => s.sport).sort()).toEqual(["badminton", "futsal", "gym"]);
    // The period before, added the same way.
    expect(total.previous?.collected).toBe(Math.round(report.branches.reduce((s, b) => s + (b.previous?.collected ?? 0), 0) * 100) / 100);
  });

  it("counts the business's stored credit once, not once per branch", async () => {
    const reach = await branchesToReport(manager, null);
    if (!reach.ok) throw new Error(reach.error);
    const report = await businessReport(reach.business, FROM(), TO());
    const credit = (await venueCreditLiability(hall)).balance;
    expect(credit).toBe(80);
    // Every branch's own report shows the business's whole credit, since it is spendable at each.
    for (const b of report.branches) expect(b.report.liabilities.owed.storedCredit).toBe(credit);
    expect(report.total.liabilities.owed.storedCredit).toBe(credit);
    expect(report.storedCredit?.balance).toBe(credit);
    const withoutCredit = report.branches.reduce((s, b) => s + b.report.liabilities.owed.total - credit, 0);
    expect(report.total.liabilities.owed.total).toBe(Math.round((withoutCredit + credit) * 100) / 100);
  });

  it("is in one currency, the install's: venues carry no currency of their own", async () => {
    const reach = await branchesToReport(owner, businessId);
    if (!reach.ok) throw new Error(reach.error);
    expect((await businessReport(reach.business, FROM(), TO())).currency).toBe(region().currency.code);
    // Were a branch ever to keep its own currency, adding branches would add ringgit to dollars: this fails first.
    const columns = (await getDb()
      .prepare("SELECT column_name FROM information_schema.columns WHERE table_name = 'venues' AND column_name LIKE '%currency%'")
      .all()) as { column_name: string }[];
    expect(columns).toEqual([]);
  });

  it("adds the money by month, month by month, for the all-branches trend", async () => {
    const reach = await branchesToReport(manager, null);
    if (!reach.ok) throw new Error(reach.error);
    const report = await businessReport(reach.business, FROM(), TO());
    const months = [...new Set(report.branches.flatMap((b) => b.report.byMonth.map((m) => m.month)))].sort();
    expect(report.total.byMonth.map((m) => m.month)).toEqual(months);
    for (const line of report.total.byMonth) {
      const of = report.branches.map((b) => b.report.byMonth.find((m) => m.month === line.month));
      expect(line.collected).toBeCloseTo(of.reduce((s, m) => s + (m?.collected ?? 0), 0), 2);
      expect(line.expected).toBeCloseTo(of.reduce((s, m) => s + Number(m?.expected ?? 0), 0), 2);
      expect(line.hours).toBeCloseTo(of.reduce((s, m) => s + (m?.hours ?? 0), 0), 6);
    }
    expect(report.total.byMonth.reduce((s, m) => s + m.expected, 0)).toBeGreaterThan(0);

    // A month only one branch traded in is still its own line, in order, and nothing is averaged.
    const column = (byMonth: { month: string; expected: number; collected: number; hours: number }[]) =>
      ({ report: { ...report.branches[0].report, byMonth }, previous: null }) as (typeof report.branches)[number];
    const added = addBranches([
      column([{ month: "2026-11", expected: 100.1, collected: 50.05, hours: 4 }, { month: "2026-12", expected: 20, collected: 20, hours: 1 }]),
      column([{ month: "2026-10", expected: 30, collected: 0, hours: 2 }, { month: "2026-11", expected: 0.2, collected: 0.1, hours: 0.5 }]),
    ]).byMonth;
    expect(added).toEqual([
      { month: "2026-10", expected: 30, collected: 0, hours: 2 },
      { month: "2026-11", expected: 100.3, collected: 50.15, hours: 4.5 },
      { month: "2026-12", expected: 20, collected: 20, hours: 1 },
    ]);
  });

  it("adds nothing of its own: a total of no branches is nothing", () => {
    const empty = addBranches([]);
    expect(empty.revenue.collected).toBe(0);
    expect(empty.utilisation.courts.percent).toBe(0);
    expect(empty.previous).toBeNull();
  });
});

describe("the exports for all branches", () => {
  it("are one file of each kind with each branch's rows under its name", async () => {
    const reach = await branchesToReport(manager, null);
    if (!reach.ok) throw new Error(reach.error);
    const csv = await branchesCsv("bookings", reach.business, FROM(), TO());
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0].startsWith('"Branch","Code"')).toBe(true);
    for (const name of ["Dewan Badminton Seri", "Futsal Seri", "Gim Seri"]) expect(lines.some((l) => l.startsWith(`"${name}",`))).toBe(true);
    expect(lines).toHaveLength(1 + 5);
    expect(csv).not.toContain("Another Company's Court");
  });

  it("add a summary of all branches that is the branches' summaries added", async () => {
    const reach = await branchesToReport(manager, null);
    if (!reach.ok) throw new Error(reach.error);
    const csv = await branchesCsv("summary", reach.business, FROM(), addDays(TO(), 30));
    const takings = csv
      .split("\r\n")
      .filter((l) => l.includes('"Total takings"'))
      .map((l) => ({ branch: l.split(",")[0].replace(/"/g, ""), gross: Number(l.split(",").at(-1)!.replace(/"/g, "")) }));
    expect(takings.map((t) => t.branch)).toEqual([...reach.business.branches.map((b) => b.name), ALL_BRANCHES]);
    const each = await Promise.all(reach.business.branches.map((b) => journalTotals(b.id, FROM(), addDays(TO(), 30))));
    const added = Math.round(each.reduce((s, t) => s + t.takings.gross, 0) * 100) / 100;
    expect(takings.at(-1)!.gross).toBe(added);
    expect(takings.slice(0, -1).reduce((s, t) => s + t.gross, 0)).toBeCloseTo(added, 2);
  });
});

describe("the routes", () => {
  type Handler = (req: NextRequest) => Promise<Response>;
  const call = async (route: "reports" | "export", query: string, who: Admin) => {
    const mod = (await (route === "reports"
      ? import("../src/app/api/admin/reports/branches/route")
      : import("../src/app/api/admin/export/branches/route"))) as { GET: Handler };
    const path = route === "reports" ? "/api/admin/reports/branches" : "/api/admin/export/branches";
    return mod.GET(new NextRequest(`http://localhost${path}?${query}`, { headers: { cookie: await cookieFor(who) } }));
  };
  const period = () => `from=${FROM()}&to=${TO()}`;

  it("give a business manager their branches and the total", async () => {
    const res = await call("reports", period(), manager);
    expect(res.status).toBe(200);
    const { report } = await res.json();
    expect(report.business.id).toBe(businessId);
    expect(report.branches).toHaveLength(3);
    expect(report.total.bookings.confirmed).toBe(5);
    // Another business's, by its id, is refused.
    expect((await call("reports", `${period()}&businessId=${otherBusinessId}`, manager)).status).toBe(403);
    expect((await call("reports", `${period()}&businessId=${businessId}`, otherManager)).status).toBe(403);
  });

  it("refuse a branch's manager, and the front desk as a manager's report", async () => {
    const asBranch = await call("reports", `${period()}&businessId=${businessId}`, branchManager);
    expect(asBranch.status).toBe(403);
    expect(JSON.stringify(await asBranch.json())).not.toContain("Futsal Seri");
    const asDesk = await call("reports", period(), desk);
    expect(asDesk.status).toBe(403);
    expect((await asDesk.json()).code).toBe("MANAGER_ONLY");
    expect((await call("export", `${period()}&kind=bookings`, branchManager)).status).toBe(403);
    expect((await call("export", `${period()}&kind=bookings`, desk)).status).toBe(403);
  });

  it("let the platform owner choose a business, and ask them to", async () => {
    expect((await call("reports", period(), owner)).status).toBe(400);
    const res = await call("reports", `${period()}&businessId=${businessId}`, owner);
    expect(res.status).toBe(200);
    expect((await res.json()).report.business.name).toBe("Seri Sports");
  });

  it("check the period as one branch's report does", async () => {
    expect((await call("reports", `from=${TO()}&to=${FROM()}`, manager)).status).toBe(400);
    expect((await call("reports", `from=${FROM()}&to=${addDays(FROM(), 400)}`, manager)).status).toBe(400);
    expect((await call("reports", `${period()}&businessId=abc`, manager)).status).toBe(400);
  });

  it("download one CSV with a Branch column, written in each branch's activity log", async () => {
    const res = await call("export", `${period()}&kind=journal`, manager);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Content-Disposition")).toContain(`journal-business-${businessId}-`);
    expect((await res.text()).replace(/^﻿/, "").startsWith('"Branch","Date"')).toBe(true);
    for (const venueId of [hall, futsal, gym]) {
      const logged = (await getDb()
        .prepare("SELECT detail FROM staff_actions WHERE venue_id = ? AND action = 'export' ORDER BY id DESC LIMIT 1")
        .get(venueId)) as { detail: string } | undefined;
      expect(logged?.detail).toContain("journal, all branches of Seri Sports");
    }
  });
});
