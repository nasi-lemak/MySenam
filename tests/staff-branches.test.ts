/// <reference types="vite/client" />
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest, NextResponse } from "next/server";
import { listActivity } from "../src/lib/activity";
import {
  ADMIN_SESSION_COOKIE,
  atBranch,
  authenticateAdmin,
  createAdmin,
  createAdminSession,
  ensureBootstrapAdmin,
  getAdminById,
  getAdminByToken,
  requireAdmin,
  roleAt,
  type Admin,
} from "../src/lib/admin-auth";
import { apiCaller, createApiKey } from "../src/lib/api-keys";
import { groupIntoBusiness } from "../src/lib/branches";
import { getDb } from "../src/lib/db";
import { mayHoldCredentialAt } from "../src/lib/credential-owners";
import { venuesToChoose } from "../src/lib/mcp/oauth";
import { apply, decide, saveRequirement, staffMayGrant } from "../src/lib/approvals";
import { registerUser } from "../src/lib/auth";
import { createResources } from "../src/lib/resources";
import { addShift, ensureRoles, listRoles, saveRole } from "../src/lib/rosters";
import { staffShiftCalendar } from "../src/lib/roster-calendar";
import { VERIFIED_BY_ROLE } from "../src/lib/participants";
import { getActingStaff } from "../src/lib/admin-auth";
import { acceptInvitation } from "../src/lib/staff-accounts";
import { POST as signOff } from "../src/app/api/admin/sign-offs/route";
import { setTransport } from "../src/lib/outbox";
import { managerOnly } from "../src/lib/roles";
import { STAFF_REFUSALS } from "../src/lib/staff-i18n/all";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { twoFactorRequired } from "../src/lib/two-factor";
import { POST as choose } from "../src/app/api/admin/auth/branch/route";
import { GET as me } from "../src/app/api/admin/auth/me/route";
import { GET as listStaff } from "../src/app/api/admin/admins/route";
import { PATCH as changeStaff } from "../src/app/api/admin/admins/[id]/route";
import { DELETE as dropBranch, POST as addBranch } from "../src/app/api/admin/admins/[id]/branches/route";
import { POST as resendInvitation } from "../src/app/api/admin/admins/invitations/[id]/route";
import { POST as markPaid } from "../src/app/api/admin/payments/route";

/**
 * One login for somebody who works at several branches of one business, with a role at each (ADR 0092;
 * docs/architecture/tenancy.md#one-login-for-several-branches).
 *
 * "Kim" is front desk at branch A and a manager at branch B of one business. Every admin route is called for her session
 * working at A, and at B: what only a manager may do is refused at A and not at B, what the desk may do is not refused at
 * either. A branch of another business is never chosen and never reached (every route, its identifiers, a marker that must
 * not show, its rows unchanged), and a branch taken off her account is out of reach at her very next request, on every
 * route too. Her API keys follow her role at each key's venue, the log records the role she acted with, and two-factor
 * authentication holds her to her highest role.
 */

type Handler = (req: NextRequest, ctx?: unknown) => Response | Promise<Response>;
type Routish = Record<string, unknown>;
const routes = import.meta.glob("../src/app/api/admin/**/route.ts");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const pathOf = (file: string) => file.replace("../src/app", "").replace("/route.ts", "");

let ownerCookie: string;
let business: number;
let branchA: number;
let branchB: number;
let otherBranch: number;
let bizManager: Admin;
let bizCookie: string;
let kim: Admin;
let kimCookie: string;
let max: Admin;
let maxCookie: string;
let managerB: Admin;
let managerA: Admin;
const theirs: Record<"B" | "C", { venue: number; courts: number[]; booking: number; code: string }> = {} as never;

let n = 0;
async function venue(name: string): Promise<number> {
  const made = await createVenue({ name, area: "Ipoh", address: `${name} Road`, phone: `05999${String(++n).padStart(5, "0")}` });
  if (!made.ok) throw new Error("venue");
  return made.venue.id;
}
async function staff(input: { name: string; venueId?: number | null; businessId?: number | null; role?: "desk" | "manager" }): Promise<Admin> {
  const made = await createAdmin({ password: "a long enough password", email: `staff${++n}@branches.my`, venueId: null, ...input });
  if (!made.ok) throw new Error(made.error);
  return made.admin;
}
const cookieFor = async (id: number) => `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(id)).token}`;
const tokenOf = (cookie: string) => cookie.split("=")[1];
const json = (path: string, method: string, cookie: string, body?: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (params: { id: string }) => ({ params: Promise.resolve(params) });

/** A venue filled with things carrying `marker`: courts, a booking. */
async function filled(marker: string, venueId: number) {
  const courts: number[] = [];
  for (const name of [`${marker} Court 1`, `${marker} Court 2`]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    courts.push(c.court.id);
  }
  const booking = await createBooking({ courtId: courts[0], date: addDays(todayISO(), 3), hours: [10], name: `${marker} Booker`, phone: `01999${String(++n).padStart(5, "0")}` });
  if (!booking.ok) throw new Error(booking.error);
  return { venue: venueId, courts, booking: booking.booking.id, code: booking.booking.code };
}

/** Every row of a venue, as text: tables with a venue_id, and those reached through its courts (as tests/tenant-sweep.test.ts). */
async function snapshot(venueId: number): Promise<string> {
  const db = getDb();
  const tables = (await db
    .prepare(
      `SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
        WHERE c.table_schema = current_schema() AND c.column_name = 'venue_id' AND t.table_type = 'BASE TABLE' ORDER BY c.table_name`
    )
    .all()) as { table_name: string }[];
  const parts: string[] = [];
  for (const { table_name } of tables) {
    const row = (await db.prepare(`SELECT COALESCE(string_agg(t::text, '|' ORDER BY t::text), '') AS v FROM ${table_name} t WHERE t.venue_id = ?`).get(venueId)) as { v: string };
    parts.push(`${table_name}:${row.v}`);
  }
  for (const table of ["bookings", "classes", "court_outages"]) {
    const row = (await db
      .prepare(`SELECT COALESCE(string_agg(t::text, '|' ORDER BY t::text), '') AS v FROM ${table} t WHERE t.court_id IN (SELECT id FROM courts WHERE venue_id = ?)`)
      .get(venueId)) as { v: string };
    parts.push(`${table}:${row.v}`);
  }
  return parts.join("\n");
}

/** One call of a route's method, as `cookie`, with every identifier it might read set to `at`'s (path, query and body). */
async function call(file: string, method: string, cookie: string, at: { venue: number; courts?: number[]; booking?: number; code?: string }, id: number) {
  const mod = (await routes[file]()) as Routish;
  const path = pathOf(file);
  const params: Record<string, string> = {};
  for (const [, name] of path.matchAll(/\[([^\]]+)\]/g)) params[name] = String(id);
  const query = new URLSearchParams({
    venueId: String(at.venue),
    ...(at.courts ? { courtId: String(at.courts[0]) } : {}),
    ...(at.booking ? { bookingId: String(at.booking) } : {}),
    ...(at.code ? { code: at.code } : {}),
    id: String(id),
    date: addDays(todayISO(), 3),
    from: todayISO(),
    to: addDays(todayISO(), 30),
  });
  const body = {
    venueId: at.venue,
    ...(at.courts ? { courtId: at.courts[0], courtIds: at.courts } : {}),
    ...(at.booking ? { bookingId: at.booking, bookingIds: [at.booking] } : {}),
    ...(at.code ? { code: at.code, codes: [at.code] } : {}),
    id,
    ids: [id],
  };
  const init: { method: string; headers: Record<string, string>; body?: string } = { method, headers: { "content-type": "application/json", cookie } };
  if (method !== "GET") init.body = JSON.stringify(body);
  const url = `http://localhost${path.replace(/\[([^\]]+)\]/g, String(id))}?${query}`;
  try {
    return await (mod[method] as Handler)(new NextRequest(url, init), { params: Promise.resolve(params) });
  } catch (err) {
    // A handler that throws on a request of the wrong shape answers 500 in Next; it refused nobody for role or venue, and showed nothing.
    threw.add(`${method} ${path}: ${err instanceof Error ? err.message.slice(0, 80) : String(err)}`);
    return new Response(JSON.stringify({ error: "threw" }), { status: 500 });
  }
}

/** Handlers that threw on the sweep's made-up requests, reported (not a refusal, and nothing shown). */
const threw = new Set<string>();

/**
 * Every admin route and method called by `cookie` at `venue`: as front desk, every `MANAGER_ONLY` route must answer 403
 * MANAGER_ONLY; and no other route (as a manager, none at all) may refuse for the role, the branch not chosen, or the venue.
 * Answers what went wrong.
 */
async function roleSweep(cookie: string, venue: number, role: "desk" | "manager"): Promise<string[]> {
  const wrong: string[] = [];
  let managerRoutes = 0;
  for (const h of await everyHandler()) {
    const res = await call(h.file, h.method, cookie, { venue }, 1);
    const said = await codeOf(res);
    if (role === "desk" && managerOnly(h.method, h.path)) {
      managerRoutes++;
      if (res.status !== 403 || said.code !== "MANAGER_ONLY") wrong.push(`${h.method} ${h.path} (manager) answered ${res.status} ${said.code ?? ""}`);
    } else if (said.code === "MANAGER_ONLY" || said.code === "BRANCH_REQUIRED" || (role === "manager" && said.code === "APR_SAFETY_AUTHORITY") || (!h.file.includes("[") && said.error === "You do not manage that venue.")) {
      wrong.push(`${h.method} ${h.path} refused as ${role}: ${said.code ?? said.error}`);
    }
  }
  if (role === "desk" && managerRoutes < 100) wrong.push(`only ${managerRoutes} manager routes found`);
  return wrong;
}

/** Every admin route and method but the session's own (signing in and out, choosing a branch). */
async function everyHandler(): Promise<{ file: string; method: string; path: string }[]> {
  const out: { file: string; method: string; path: string }[] = [];
  for (const file of Object.keys(routes).sort()) {
    if (file.includes("/admin/auth/")) continue;
    const mod = (await routes[file]()) as Routish;
    for (const method of METHODS) if (typeof mod[method] === "function") out.push({ file, method, path: pathOf(file).replace(/\[[^\]]+\]/g, "1") });
  }
  return out;
}

async function codeOf(res: Response): Promise<{ code?: string; error?: string; text: string }> {
  const text = await res.text();
  try {
    const data = JSON.parse(text) as { code?: string; error?: string };
    return { ...data, text };
  } catch {
    return { text };
  }
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!;
  ownerCookie = await cookieFor(owner.id);
  branchA = await venue("Smash A");
  branchB = await venue("ZZB Smash B");
  otherBranch = await venue("ZZC Elsewhere");
  const db = getDb();
  business = ((await db.prepare("INSERT INTO businesses (name) VALUES ('Smash Chain') RETURNING id").get()) as { id: number }).id;
  const other = ((await db.prepare("INSERT INTO businesses (name) VALUES ('Other Chain') RETURNING id").get()) as { id: number }).id;
  await db.prepare("UPDATE venues SET business_id = ? WHERE id IN (?, ?)").run(business, branchA, branchB);
  await db.prepare("UPDATE venues SET business_id = ? WHERE id = ?").run(other, otherBranch);
  theirs.B = await filled("ZZB", branchB);
  theirs.C = await filled("ZZC", otherBranch);
  await staff({ name: "ZZC Manager", venueId: otherBranch, role: "manager" });

  bizManager = await staff({ name: "Bina Business", businessId: business });
  bizCookie = await cookieFor(bizManager.id);
  managerA = await staff({ name: "Mira Manager A", venueId: branchA, role: "manager" });
  managerB = await staff({ name: "Musa Manager B", venueId: branchB, role: "manager" });
  kim = await staff({ name: "Kim Two-Branch", venueId: branchA, role: "desk" });
  // Given branch B, as a manager, by the business's manager under Branches & staff.
  const added = await addBranch(json(`/api/admin/admins/${kim.id}/branches`, "POST", bizCookie, { venueId: branchB, role: "manager" }), ctx({ id: String(kim.id) }));
  expect(added.status).toBe(201);
  kimCookie = await cookieFor(kim.id);
  // The other way round: a manager at his home branch A, front desk at B.
  max = await staff({ name: "Max Two-Branch", venueId: branchA, role: "manager" });
  const maxAdded = await addBranch(json(`/api/admin/admins/${max.id}/branches`, "POST", bizCookie, { venueId: branchB, role: "desk" }), ctx({ id: String(max.id) }));
  expect(maxAdded.status).toBe(201);
  maxCookie = await cookieFor(max.id);
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the account and its branches (migration 0383)", () => {
  it("holds each branch with its own role, its home first; one function answers the role at a venue", async () => {
    const account = (await getAdminById(kim.id))!;
    expect(account.heldBranches).toEqual([
      { venueId: branchA, role: "desk" },
      { venueId: branchB, role: "manager" },
    ]);
    expect(account.venueIds).toEqual([branchA, branchB]);
    // Read as a whole, never more than it holds anywhere.
    expect(account.role).toBe("desk");
    expect(roleAt(account, branchA)).toBe("desk");
    expect(roleAt(account, branchB)).toBe("manager");
    expect(roleAt(account, otherBranch)).toBeNull();
    const atA = atBranch(account, branchA)!;
    expect([atA.venueId, atA.venueIds, atA.role]).toEqual([branchA, [branchA], "desk"]);
    expect(roleAt(atA, branchB)).toBeNull();
    expect(atBranch(account, otherBranch)).toBeNull();
    // The shapes before keep working: one branch, a business-level account, the owner.
    expect((await getAdminById(managerA.id))!.heldBranches).toEqual([{ venueId: branchA, role: "manager" }]);
    const biz = (await getAdminById(bizManager.id))!;
    expect([biz.heldBranches, roleAt(biz, branchA), roleAt(biz, otherBranch)]).toEqual([null, "manager", null]);
  });

  it("keeps every branch account's home row with it, whatever writes admins; a business-level account holds none", async () => {
    const db = getDb();
    const missing = await db
      .prepare(
        `SELECT a.id FROM admins a WHERE a.venue_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM admin_branches ab WHERE ab.admin_id = a.id AND ab.venue_id = a.venue_id AND ab.role = a.role)`
      )
      .all();
    expect(missing).toEqual([]);
    expect(await db.prepare("SELECT 1 FROM admin_branches ab JOIN admins a ON a.id = ab.admin_id WHERE a.venue_id IS NULL").all()).toEqual([]);
    // Made a business manager (the owner grouping venues): its branches go with the move.
    const promoted = await staff({ name: "Pat Promoted", venueId: branchA, role: "desk" });
    const grouped = await groupIntoBusiness({ businessId: business, venueIds: [branchA], managerIds: [promoted.id] });
    expect(grouped.ok).toBe(true);
    expect(await db.prepare("SELECT 1 FROM admin_branches WHERE admin_id = ?").all(promoted.id)).toEqual([]);
  });

  it("refuses, in the database too, a branch of another business or a row for an account that is not branch staff", async () => {
    const db = getDb();
    await expect(db.prepare("INSERT INTO admin_branches (admin_id, venue_id, role) VALUES (?, ?, 'manager')").run(kim.id, otherBranch)).rejects.toThrow(/same business/);
    await expect(db.prepare("INSERT INTO admin_branches (admin_id, venue_id, role) VALUES (?, ?, 'manager')").run(bizManager.id, branchA)).rejects.toThrow(/not a branch account/);
  });
});

describe("the dashboard asks which branch", () => {
  it("before anything else: every admin route but the session's own answers 409 BRANCH_REQUIRED until one is chosen", async () => {
    const fresh = await cookieFor(kim.id);
    const shown = await (await me(json("/api/admin/auth/me", "GET", fresh))).json();
    expect(shown.branchRequired).toBe(true);
    expect(shown.venues).toEqual([]);
    expect(shown.branches).toEqual([
      { venueId: branchA, name: "Smash A", role: "desk" },
      { venueId: branchB, name: "ZZB Smash B", role: "manager" },
    ]);
    const notAsked: string[] = [];
    for (const h of await everyHandler()) {
      const res = await call(h.file, h.method, fresh, { venue: branchA }, 1);
      const said = await codeOf(res);
      if (res.status !== 409 || said.code !== "BRANCH_REQUIRED") notAsked.push(`${h.method} ${h.path}: ${res.status} ${said.code ?? ""}`);
    }
    expect(notAsked).toEqual([]);
    expect(STAFF_REFUSALS["Choose which branch you are working at first."]).toBeTruthy();
  });

  it("chooses only one of the account's branches, kept for the session; never a branch of another business", async () => {
    const refused = await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: otherBranch }));
    expect(refused.status).toBe(403);
    expect(STAFF_REFUSALS[(await refused.json()).error]).toBeTruthy();
    const chosen = await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchA }));
    expect(chosen.status).toBe(200);
    const session = (await getAdminByToken(tokenOf(kimCookie)))!;
    expect([session.venueId, session.venueIds, session.role]).toEqual([branchA, [branchA], "desk"]);
    const shown = await (await me(json("/api/admin/auth/me", "GET", kimCookie))).json();
    expect(shown.branchRequired).toBeUndefined();
    expect(shown.venues.map((v: { id: number }) => v.id)).toEqual([branchA]);
    expect(shown.canManage).toBe(false);
    expect(shown.branches.map((b: { role: string }) => b.role)).toEqual(["desk", "manager"]);
  });
});

describe("every admin route reads the role held at the branch worked at", () => {
  it("at A, where she is front desk: every manager route is refused MANAGER_ONLY; every desk route is not refused for role or venue", async () => {
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchA }))).status).toBe(200);
    expect(await roleSweep(kimCookie, branchA, "desk")).toEqual([]);
  }, 240_000);

  it("at B, where she is a manager: no route refuses her for her role or the venue", async () => {
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(200);
    expect(await roleSweep(kimCookie, branchB, "manager")).toEqual([]);
  }, 240_000);

  it("the other way round, for Max, a manager at his home A and front desk at B: refused at B, not at A", async () => {
    expect((await choose(json("/api/admin/auth/branch", "POST", maxCookie, { venueId: branchB }))).status).toBe(200);
    expect(await roleSweep(maxCookie, branchB, "desk")).toEqual([]);
    expect((await choose(json("/api/admin/auth/branch", "POST", maxCookie, { venueId: branchA }))).status).toBe(200);
    expect(await roleSweep(maxCookie, branchA, "manager")).toEqual([]);
  }, 480_000);

  it("never reaches a branch of another business: on every route with its identifiers, nothing of it shows and nothing of it changes", async () => {
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(200);
    const before = await snapshot(otherBranch);
    const leaked: string[] = [];
    const C = theirs.C;
    for (const h of await everyHandler())
      for (const id of h.file.includes("[") ? [C.venue, C.booking, ...C.courts] : [C.booking]) {
        const res = await call(h.file, h.method, kimCookie, C, id);
        if ((await res.text()).includes("ZZC")) leaked.push(`${h.method} ${h.path} (id ${id}) answered ${res.status} with the other business's data`);
      }
    expect(leaked).toEqual([]);
    expect(await snapshot(otherBranch)).toBe(before);
  }, 300_000);
});

describe("the sweep's own report", () => {
  it("lists the handlers that threw on its made-up requests", () => {
    console.log("handlers that threw on the sweep's requests:", [...threw]);
    expect(threw.size).toBeLessThan(10);
  });
});

describe("the activity log", () => {
  it("records the role she acted with at each branch", async () => {
    const made = await createCourt({ venueId: branchA, name: "A Court", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    const courtA = made.court.id;
    const atA = await createBooking({ courtId: courtA, date: addDays(todayISO(), 5), hours: [11], name: "Ali", phone: "0161110001" });
    const atB = await createBooking({ courtId: theirs.B.courts[1], date: addDays(todayISO(), 5), hours: [12], name: "Abu", phone: "0161110002" });
    if (!atA.ok || !atB.ok) throw new Error("booking");
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchA }))).status).toBe(200);
    expect((await markPaid(json("/api/admin/payments", "POST", kimCookie, { code: atA.booking.code, paid: true, via: "cash" }))).status).toBe(200);
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(200);
    expect((await markPaid(json("/api/admin/payments", "POST", kimCookie, { code: atB.booking.code, paid: true, via: "cash" }))).status).toBe(200);
    const [paidA] = await listActivity([branchA], { bookingCode: atA.booking.code });
    const [paidB] = await listActivity([branchB], { bookingCode: atB.booking.code });
    expect([paidA.adminName, paidA.action, paidA.actingRole]).toEqual(["Kim Two-Branch", "payment.paid", "desk"]);
    expect([paidB.adminName, paidB.action, paidB.actingRole]).toEqual(["Kim Two-Branch", "payment.paid", "manager"]);
  });
});

describe("keys and webhook addresses follow her role at the key's venue (ADR 0064)", () => {
  it("hold at B, where she manages, and not at A, where she is front desk; made front desk at B, hers there stop and are logged", async () => {
    const lee = await staff({ name: "Lee Keys", venueId: branchA, role: "desk" });
    expect((await addBranch(json(`/api/admin/admins/${lee.id}/branches`, "POST", bizCookie, { venueId: branchB, role: "manager" }), ctx({ id: String(lee.id) }))).status).toBe(201);
    expect(await mayHoldCredentialAt(lee.id, branchB)).toBe(true);
    expect(await mayHoldCredentialAt(lee.id, branchA)).toBe(false);
    const status = async (key: string) => {
      const caller = await apiCaller(new NextRequest("http://localhost/api/v1/venue", { headers: { authorization: `Bearer ${key}`, "x-forwarded-for": "203.0.113.9" } }), "read");
      return caller instanceof NextResponse ? caller.status : 200;
    };
    const atB = await createApiKey(branchB, { name: "Lee's own at B", scope: "read" }, lee.id);
    const atA = await createApiKey(branchA, { name: "Lee's own at A", scope: "read" }, lee.id);
    if (!atB.ok || !atA.ok) throw new Error("key");
    expect(await status(atB.key)).toBe(200);
    expect(await status(atA.key)).not.toBe(200);
    // Without saying at which branch, a role change on an account of several is refused.
    const unsaid = await changeStaff(json(`/api/admin/admins/${lee.id}`, "PATCH", bizCookie, { role: "desk" }), ctx({ id: String(lee.id) }));
    expect(unsaid.status).toBe(400);
    expect(STAFF_REFUSALS[(await unsaid.json()).error]).toBeTruthy();
    const demoted = await changeStaff(json(`/api/admin/admins/${lee.id}`, "PATCH", bizCookie, { role: "desk", venueId: branchB }), ctx({ id: String(lee.id) }));
    expect(demoted.status).toBe(200);
    expect((await getAdminById(lee.id))!.heldBranches).toEqual([
      { venueId: branchA, role: "desk" },
      { venueId: branchB, role: "desk" },
    ]);
    expect(await status(atB.key)).not.toBe(200);
    const log = await listActivity([branchB]);
    expect(log.some((a) => a.action === "integration.changed" && a.detail?.includes("Lee's own at B"))).toBe(true);
    expect(log.find((a) => a.action === "staff.role")?.detail).toBe("Lee Keys: manager → desk at ZZB Smash B");
  });

  it("an assistant may be connected to each branch with the role held there", async () => {
    expect(await venuesToChoose((await getAdminById(kim.id))!)).toEqual([
      { id: branchA, name: "Smash A", role: "desk" },
      { id: branchB, name: "ZZB Smash B", role: "manager" },
    ]);
  });
});

describe("two-factor authentication", () => {
  it("holds the account to its highest role, at whichever branch it works", async () => {
    vi.stubEnv("MYSENAM_STAFF_2FA", "managers");
    const atA = (await getAdminByToken(tokenOf(await cookieFor(kim.id))))!;
    expect(twoFactorRequired({ ...atA, ...atBranch(atA, branchA)! })).toBe(true);
    const deskOnly = await staff({ name: "Dee Desk Only", venueId: branchA, role: "desk" });
    expect(twoFactorRequired((await getAdminById(deskOnly.id))!)).toBe(false);
    // Working at A as front desk, still turned away until it is set up.
    const session = await cookieFor(kim.id);
    expect((await choose(json("/api/admin/auth/branch", "POST", session, { venueId: branchA }))).status).toBe(200);
    const res = await requireAdmin(json("/api/admin/bookings?venueId=" + branchA, "GET", session));
    expect(res instanceof NextResponse && (await res.json()).code).toBe("TWO_FACTOR_REQUIRED");
  });
});

describe("who manages an account of several branches", () => {
  it("a business manager or the owner; a branch manager, even at one of its branches, does not", async () => {
    const asB = await (await listStaff(json("/api/admin/admins", "GET", await cookieFor(managerB.id)))).json();
    const seen = asB.admins.find((a: Admin) => a.id === kim.id);
    expect(seen).toBeTruthy();
    expect(seen.manageable).toBe(false);
    const asBiz = await (await listStaff(json("/api/admin/admins", "GET", bizCookie))).json();
    expect(asBiz.admins.find((a: Admin) => a.id === kim.id).manageable).toBe(true);
    // Not by a branch manager at her home branch, nor at the other.
    for (const m of [managerA, managerB]) {
      const cookie = await cookieFor(m.id);
      expect((await changeStaff(json(`/api/admin/admins/${kim.id}`, "PATCH", cookie, { name: "Renamed" }), ctx({ id: String(kim.id) }))).status).toBe(403);
      expect((await addBranch(json(`/api/admin/admins/${kim.id}/branches`, "POST", cookie, { venueId: branchB, role: "desk" }), ctx({ id: String(kim.id) }))).status).toBe(403);
    }
    // Kim herself, working as a manager at B, gives nobody a branch: that is a business manager's.
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(200);
    const asKim = await addBranch(json(`/api/admin/admins/${managerB.id}/branches`, "POST", kimCookie, { venueId: branchA, role: "desk" }), ctx({ id: String(managerB.id) }));
    expect(asKim.status).toBe(403);
    expect(STAFF_REFUSALS[(await asKim.json()).error]).toBeTruthy();
  });

  it("a new address for it is the business manager's to send again, not a branch manager's", async () => {
    // An install that sends email: the new address is invited, and the account moves only when it is used.
    setTransport({ name: "test", send: async () => undefined });
    const moved = await changeStaff(json(`/api/admin/admins/${kim.id}`, "PATCH", bizCookie, { email: "kim.new@branches.my" }), ctx({ id: String(kim.id) }));
    expect((await moved.json()).invited).toBe(true);
    const row = (await getDb().prepare("SELECT id FROM staff_invitations WHERE admin_id = ? AND withdrawn_at IS NULL AND accepted_at IS NULL").get(kim.id)) as { id: number };
    const taken = await resendInvitation(json(`/api/admin/admins/invitations/${row.id}`, "POST", await cookieFor(managerA.id), { email: "attacker@example.my" }), ctx({ id: String(row.id) }));
    expect(taken.status).toBe(403);
    // Withdrawn by the business manager, so the rest runs on her address as it was.
    const { DELETE: withdraw } = await import("../src/app/api/admin/admins/invitations/[id]/route");
    expect((await withdraw(json(`/api/admin/admins/invitations/${row.id}`, "DELETE", bizCookie), ctx({ id: String(row.id) }))).status).toBe(200);
    setTransport(null);
  });

  it("gives branches of the business only, never twice, and keeps at least one", async () => {
    const add = (venueId: number, cookie = bizCookie) => addBranch(json(`/api/admin/admins/${kim.id}/branches`, "POST", cookie, { venueId, role: "desk" }), ctx({ id: String(kim.id) }));
    expect((await add(otherBranch)).status).toBe(403);
    // The owner, who may manage anybody, is still refused another business's branch.
    const byOwner = await add(otherBranch, ownerCookie);
    expect(byOwner.status).toBe(409);
    expect(STAFF_REFUSALS[(await byOwner.json()).error]).toBeTruthy();
    expect((await add(branchB)).status).toBe(409);
    const single = await staff({ name: "Sol Single", venueId: branchA, role: "desk" });
    const last = await dropBranch(json(`/api/admin/admins/${single.id}/branches`, "DELETE", bizCookie, { venueId: branchA }), ctx({ id: String(single.id) }));
    expect(last.status).toBe(409);
    expect(STAFF_REFUSALS[(await last.json()).error]).toBeTruthy();
    const biz = await addBranch(json(`/api/admin/admins/${bizManager.id}/branches`, "POST", ownerCookie, { venueId: branchA, role: "desk" }), ctx({ id: String(bizManager.id) }));
    expect(biz.status).toBe(409);
  });
});

describe("approvals and sign-offs read the role held at the venue (review of 3cce177)", () => {
  let applicants = 0;
  const applyAtB = async () => {
    const made = await registerUser({ name: `Archer ${++applicants}`, email: `archer${applicants}@branches.my`, phone: `017888${String(applicants).padStart(4, "0")}`, password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now') WHERE id = ?").run(made.user.id);
    const applied = await apply(made.user, { venueId: branchB, sport: "archery", declaration: true, adult: true });
    if (!applied.ok) throw new Error(`${applied.code}: ${applied.error}`);
    return applied.request.id;
  };

  beforeAll(async () => {
    const lane = await createResources({ venueId: branchB, sport: "archery", name: "ZZB Lane", offPeakRate: 30, peakRate: 30, capacity: 1 });
    if (!lane.ok) throw new Error(lane.error);
    // A safety-assessed activity at B (the default review level): a manager, a named coach or delegated staff decides.
    const saved = await saveRequirement(branchB, { sport: "archery", declaration: "I will follow the range officer's calls.", validDays: 365 });
    if (!saved.ok) throw new Error(saved.error);
  });

  it("a manager at home, front desk at B, may not approve a safety assessment at B, nor record a sign-off for it there", async () => {
    const id = await applyAtB();
    const asMax = await decide({ kind: "staff", admin: { id: max.id, name: max.name } }, id, "approve", { venueId: branchB });
    expect(asMax).toMatchObject({ ok: false, code: "APR_SAFETY_AUTHORITY" });
    const authority = await decide({ kind: "staff", admin: { id: max.id, name: max.name } }, id, "authority", { venueId: branchB });
    expect(authority).toMatchObject({ ok: false, code: "APR_SAFETY_AUTHORITY" });
    const assessed = await decide({ kind: "staff", admin: { id: max.id, name: max.name } }, id, "in_person", { venueId: branchB });
    expect(assessed).toMatchObject({ ok: false, code: "APR_SAFETY_AUTHORITY" });
    expect(await staffMayGrant(max.id, branchB, "archery")).toBe(false);
    expect((await choose(json("/api/admin/auth/branch", "POST", maxCookie, { venueId: branchB }))).status).toBe(200);
    const recorded = await signOff(json("/api/admin/sign-offs", "POST", maxCookie, { venueId: branchB, sport: "archery", phone: "0178880002", name: "Walk In" }));
    expect(recorded.status).toBe(403);
    expect((await recorded.json()).code).toBe("APR_SAFETY_AUTHORITY");
  });

  it("front desk at home, a manager at B, may approve at B", async () => {
    expect(await staffMayGrant(kim.id, branchB, "archery")).toBe(true);
    const id = await applyAtB();
    const asKim = await decide({ kind: "staff", admin: { id: kim.id, name: kim.name } }, id, "approve", { venueId: branchB });
    expect(asKim.ok).toBe(true);
  });
});

describe("pages outside the admin routes (getActingStaff)", () => {
  it("act at the branch the session chose, with the role there; not chosen, with the lowest role", async () => {
    const session = await cookieFor(kim.id);
    const asked = () => new NextRequest("http://localhost/api/bookings", { method: "POST", headers: { cookie: session } });
    const unchosen = (await getActingStaff(asked()))!;
    expect([unchosen.role, unchosen.venueIds]).toEqual(["desk", [branchA, branchB]]);
    expect((await choose(json("/api/admin/auth/branch", "POST", session, { venueId: branchB }))).status).toBe(200);
    // What the counter booking's manager override asks (app/api/bookings: staff.role, canAccessVenue): a manager of B.
    const atB = (await getActingStaff(asked()))!;
    expect([atB.role, atB.venueIds, roleAt(atB, branchB)]).toEqual(["manager", [branchB], "manager"]);
  });
});

describe("a new address waiting when an account is given more (review of 3cce177)", () => {
  beforeAll(() => setTransport({ name: "test", send: async () => undefined }));
  afterAll(() => setTransport(null));
  const tokenFor = async (email: string) => {
    const body = ((await getDb().prepare("SELECT body FROM messages WHERE recipient = ? ORDER BY id DESC LIMIT 1").get(email)) as { body: string }).body;
    return /token=([A-Za-z0-9_-]+)/.exec(body)![1];
  };
  const deskOnlyWithNewAddress = async (email: string) => {
    const desk = await staff({ name: "Dan Desk", venueId: branchA, role: "desk" });
    const moved = await changeStaff(json(`/api/admin/admins/${desk.id}`, "PATCH", await cookieFor(managerA.id), { email }), ctx({ id: String(desk.id) }));
    expect((await moved.json()).invited).toBe(true);
    return desk;
  };

  it("is withdrawn when a business manager gives the account another branch, or changes its role", async () => {
    const one = await deskOnlyWithNewAddress("one@attacker.example");
    expect((await addBranch(json(`/api/admin/admins/${one.id}/branches`, "POST", bizCookie, { venueId: branchB, role: "manager" }), ctx({ id: String(one.id) }))).status).toBe(201);
    expect(await acceptInvitation(await tokenFor("one@attacker.example"), "a long enough password")).toMatchObject({ ok: false, code: "RESET_INVALID" });
    const two = await deskOnlyWithNewAddress("two@attacker.example");
    expect((await changeStaff(json(`/api/admin/admins/${two.id}`, "PATCH", bizCookie, { role: "manager" }), ctx({ id: String(two.id) }))).status).toBe(200);
    expect(await acceptInvitation(await tokenFor("two@attacker.example"), "a long enough password")).toMatchObject({ ok: false, code: "RESET_INVALID" });
    expect((await getAdminById(two.id))!.email).not.toBe("two@attacker.example");
  });

  it("is refused on accepting where the inviter may no longer manage the account as it now is", async () => {
    const three = await deskOnlyWithNewAddress("three@attacker.example");
    // Given more by a path that left the invitation out: the acceptance itself asks again.
    await getDb().prepare("INSERT INTO admin_branches (admin_id, venue_id, role) VALUES (?, ?, 'manager')").run(three.id, branchB);
    expect(await acceptInvitation(await tokenFor("three@attacker.example"), "a long enough password")).toMatchObject({ ok: false, code: "RESET_INVALID" });
    expect((await getAdminById(three.id))!.email).not.toBe("three@attacker.example");
    // Still within the inviter's reach, it moves as before.
    const four = await deskOnlyWithNewAddress("four@branches.my");
    expect(await acceptInvitation(await tokenFor("four@branches.my"), "a long enough password")).toMatchObject({ ok: true });
    expect((await getAdminById(four.id))!.email).toBe("four@branches.my");
  });
});

describe("what else reads the role at the venue (review of 3cce177)", () => {
  it("who works where leaves out a row of another business even if one got past the database's check (migration 0384)", async () => {
    const db = getDb();
    await db.prepare("ALTER TABLE admin_branches DISABLE TRIGGER admin_branches_checked").run();
    try {
      await db.prepare("INSERT INTO admin_branches (admin_id, venue_id, role) VALUES (?, ?, 'manager')").run(managerA.id, otherBranch);
      expect(await db.prepare("SELECT 1 FROM staff_venue_roles WHERE admin_id = ? AND venue_id = ?").all(managerA.id, otherBranch)).toEqual([]);
      expect(await mayHoldCredentialAt(managerA.id, otherBranch)).toBe(false);
      expect(roleAt((await getAdminById(managerA.id))!, otherBranch)).toBeNull();
    } finally {
      await db.prepare("DELETE FROM admin_branches WHERE admin_id = ? AND venue_id = ?").run(managerA.id, otherBranch);
      await db.prepare("ALTER TABLE admin_branches ENABLE TRIGGER admin_branches_checked").run();
    }
  });

  it("a person's export names who verified something by their role at the venue it was at (VERIFIED_BY_ROLE)", async () => {
    // The fragment as the exports use it: `a` the staff account, `v` the venue the record is at.
    const said = async (adminId: number, venueId: number) =>
      ((await getDb().prepare(`SELECT ${VERIFIED_BY_ROLE} AS r FROM admins a, venues v WHERE a.id = ? AND v.id = ?`).get(adminId, venueId)) as { r: string }).r;
    expect(await said(max.id, branchA)).toBe("manager");
    expect(await said(max.id, branchB)).toBe("front desk");
    expect(await said(kim.id, branchA)).toBe("front desk");
    expect(await said(kim.id, branchB)).toBe("manager");
    expect(await said(bizManager.id, branchB)).toBe("manager");
  });

  it("the staff shift calendar has every branch's shifts, each with its place", async () => {
    const shifts: [number, string][] = [];
    for (const v of [branchA, branchB]) {
      await ensureRoles(v);
      const role = (await listRoles(v)).find((x) => x.key === "instructor")!;
      await saveRole(v, { id: role.id, qualification: "" });
      const made = await addShift(v, { roleId: role.id, personKind: "staff", personId: kim.id, weekday: new Date().getUTCDay(), fromMin: 10 * 60, toMin: 11 * 60 });
      if (!made.ok) throw new Error(made.error);
      shifts.push([v, made.shift.id.toString()]);
    }
    const feed = await staffShiftCalendar({ id: kim.id, name: kim.name, venueId: branchA }, "en");
    expect(feed).toContain("LOCATION:Smash A");
    expect(feed).toContain("LOCATION:ZZB Smash B");
    expect(feed).toMatch(/X-WR-CALNAME:Smash A\\, ZZB Smash B: my shifts/);
  });
});

describe("a branch taken off the account", () => {
  it("is out of reach at the very next request, on every route: nothing of it shows and nothing of it changes", async () => {
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(200);
    // Working at B as a manager, the reports there open.
    const reports = await call("../src/app/api/admin/reports/route.ts", "GET", kimCookie, { venue: branchB }, 1);
    expect(reports.status).toBe(200);
    const dropped = await dropBranch(json(`/api/admin/admins/${kim.id}/branches`, "DELETE", bizCookie, { venueId: branchB }), ctx({ id: String(kim.id) }));
    expect(dropped.status).toBe(200);
    expect((await listActivity([branchB])).find((a) => a.action === "staff.branch_removed")?.detail).toContain("Kim Two-Branch");
    // The same session, next request: front desk at A, the one branch left; B is not chosen again.
    const session = (await getAdminByToken(tokenOf(kimCookie)))!;
    expect([session.venueIds, session.role]).toEqual([[branchA], "desk"]);
    expect((await choose(json("/api/admin/auth/branch", "POST", kimCookie, { venueId: branchB }))).status).toBe(403);
    expect((await call("../src/app/api/admin/reports/route.ts", "GET", kimCookie, { venue: branchB }, 1)).status).toBe(403);
    const before = await snapshot(branchB);
    const leaked: string[] = [];
    const B = theirs.B;
    for (const h of await everyHandler())
      for (const id of h.file.includes("[") ? [B.venue, B.booking, ...B.courts] : [B.booking]) {
        const res = await call(h.file, h.method, kimCookie, B, id);
        const text = await res.text();
        if (text.includes("ZZB")) leaked.push(`${h.method} ${h.path} (id ${id}) answered ${res.status} with the removed branch's data`);
      }
    expect(leaked).toEqual([]);
    expect(await snapshot(branchB)).toBe(before);
  }, 300_000);

  it("taking the home branch off moves the home to the branch left, with its role there", async () => {
    const jo = await staff({ name: "Jo Home", venueId: branchA, role: "desk" });
    expect((await addBranch(json(`/api/admin/admins/${jo.id}/branches`, "POST", bizCookie, { venueId: branchB, role: "manager" }), ctx({ id: String(jo.id) }))).status).toBe(201);
    expect((await dropBranch(json(`/api/admin/admins/${jo.id}/branches`, "DELETE", bizCookie, { venueId: branchA }), ctx({ id: String(jo.id) }))).status).toBe(200);
    const after = (await getAdminById(jo.id))!;
    expect([after.venueId, after.role, after.heldBranches]).toEqual([branchB, "manager", [{ venueId: branchB, role: "manager" }]]);
  });
});
