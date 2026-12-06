import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_MARKETPLACE = "on";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { BUSINESS_TYPE_IDS } from "../src/lib/guide/business-types";
import { pruneOldData } from "../src/lib/privacy";
import { POLICIES, resetRateLimits } from "../src/lib/rate-limit";
import { createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import {
  SALES_COUNT_DAYS_KEPT,
  countSalesEvent,
  declinedCounting,
  pruneSalesCounts,
  salesCounts,
  salesDay,
} from "../src/lib/venue-sales-counts";
import { ACTIVITIES_ONLY, SALES_CTAS, SALES_EVENTS, isSalesCount, pageCounts } from "../src/lib/venue-sales-events";
import { POST as count } from "../src/app/api/venue-sales/count/route";
import { POST as apply } from "../src/app/api/venue-applications/route";
import { GET as ownerView } from "../src/app/api/admin/venue-sales-counts/route";

/**
 * The venue sales pages' counts (ADR 0100, docs/features/venue-guide.md#counting-the-sales-page): daily totals of a
 * fixed list of events and subjects, one upsert each, on the install's own day; nothing about the visitor, no cookie,
 * not counted for a browser that asks not to be; an application counted after it is made and never refused for it;
 * the totals the platform owner's alone.
 */

const db = () => getDb();
const rows = async () =>
  (await db().prepare("SELECT day, event, subject, count FROM venue_sales_counts ORDER BY day, event, subject").all()) as {
    day: string;
    event: string;
    subject: string;
    count: number;
  }[];
const total = async (event: string, subject: string, day = salesDay()) =>
  ((await db().prepare("SELECT count FROM venue_sales_counts WHERE day = ? AND event = ? AND subject = ?").get(day, event, subject)) as { count: number } | undefined)?.count ?? 0;

let n = 0;
const send = (payload: unknown, headers: Record<string, string> = {}) =>
  count(
    new NextRequest("http://localhost/api/venue-sales/count", {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", "x-forwarded-for": `203.0.113.${(++n % 200) + 1}`, ...headers },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  );

let ownerCookie: string;
let managerCookie: string;
let deskCookie: string;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
  const v = await createVenue({ name: "Counting Hall", area: "PJ", address: "1 Jalan Kira", phone: "0377770123" });
  if (!v.ok) throw new Error(v.error);
  const manager = await createAdmin({ name: "Hall Manager", email: "manager@counting.my", password: "a long enough password", venueId: v.venue.id, role: "manager" });
  const desk = await createAdmin({ name: "Hall Desk", email: "desk@counting.my", password: "a long enough password", venueId: v.venue.id, role: "desk" });
  if (!manager.ok || !desk.ok) throw new Error("staff");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
});

afterEach(async () => {
  await db().prepare("DELETE FROM venue_sales_counts").run();
  await resetRateLimits();
  process.env.MYSENAM_MARKETPLACE = "on";
  vi.restoreAllMocks();
});

describe("what is counted", () => {
  it("is a fixed list: the sales page and each kind's page, the calls to action, each kind's fit, the form and the application", () => {
    expect(SALES_EVENTS.view).toEqual(["for-venues", ...BUSINESS_TYPE_IDS]);
    expect(BUSINESS_TYPE_IDS).toHaveLength(13);
    expect(SALES_EVENTS.fit).toEqual([...BUSINESS_TYPE_IDS, ACTIVITIES_ONLY]);
    expect(isSalesCount("view", "for-venues")).toBe(true);
    expect(isSalesCount("view", "swimming")).toBe(true);
    for (const id of SALES_CTAS) expect(isSalesCount("cta", id)).toBe(true);
    expect(isSalesCount("register-start", "fit")).toBe(true);
    expect(isSalesCount("register-done", "plain")).toBe(true);
    // Anything else is not a count: an unknown event or subject, a page that is not a sales page, a value that is not text.
    for (const [event, subject] of [
      ["view", "pricing"],
      ["view", ""],
      ["cta", "hero-setup "],
      ["click", "hero-setup"],
      ["fit", "for-venues"],
      ["register-start", ""],
      ["toString", ""],
      ["__proto__", "x"],
      ["view", 1],
      [null, "for-venues"],
    ] as [unknown, unknown][])
      expect(isSalesCount(event, subject), `${String(event)} ${String(subject)}`).toBe(false);
  });

  it("a page counts its view, and a choice each kind once (or the activities alone)", () => {
    expect(pageCounts("for-venues")).toEqual([{ event: "view", subject: "for-venues" }]);
    expect(pageCounts("swimming")).toEqual([{ event: "view", subject: "swimming" }]);
    expect(pageCounts("for-venues", { types: ["swimming", "mixed"], activities: ["yoga"] })).toEqual([
      { event: "view", subject: "for-venues" },
      { event: "fit", subject: "swimming" },
      { event: "fit", subject: "mixed" },
    ]);
    expect(pageCounts("for-venues", { types: [], activities: ["yoga"] })).toEqual([
      { event: "view", subject: "for-venues" },
      { event: "fit", subject: ACTIVITIES_ONLY },
    ]);
    expect(pageCounts("for-venues", { types: [], activities: [] })).toEqual([{ event: "view", subject: "for-venues" }]);
  });
});

describe("counting", () => {
  it("adds one to the day's row for the event and subject, by upsert, and writes nothing for anything not listed", async () => {
    expect(await countSalesEvent("view", "for-venues")).toBe(true);
    expect(await countSalesEvent("view", "for-venues")).toBe(true);
    expect(await countSalesEvent("cta", "hero-setup")).toBe(true);
    expect(await countSalesEvent("view", "somewhere-else")).toBe(false);
    expect(await countSalesEvent("visitor", "for-venues")).toBe(false);
    const today = salesDay();
    expect(await rows()).toEqual([
      { day: today, event: "cta", subject: "hero-setup", count: 1 },
      { day: today, event: "view", subject: "for-venues", count: 2 },
    ]);
    // Only these four columns: nothing about who.
    const columns = ((await db().prepare("SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'venue_sales_counts' ORDER BY ordinal_position").all()) as { c: string }[]).map((r) => r.c);
    expect(columns).toEqual(["day", "event", "subject", "count"]);
  });

  it("counts on the install's own day, not UTC's", async () => {
    // 23:30 UTC on 5 December is 07:30 on 6 December in Kuala Lumpur.
    const late = new Date("2026-12-05T23:30:00Z");
    expect(salesDay(late)).toBe("2026-12-06");
    expect(salesDay(new Date("2026-12-05T15:59:00Z"))).toBe("2026-12-05");
    await countSalesEvent("view", "for-venues", late);
    expect(await total("view", "for-venues", "2026-12-06")).toBe(1);
    expect(await total("view", "for-venues", "2026-12-05")).toBe(0);
  });

  it("is not done for a browser that asks not to be tracked", () => {
    const h = (headers: Record<string, string>) => (name: string) => headers[name] ?? null;
    expect(declinedCounting(h({ "sec-gpc": "1" }))).toBe(true);
    expect(declinedCounting(h({ dnt: "1" }))).toBe(true);
    expect(declinedCounting(h({ dnt: "0" }))).toBe(false);
    expect(declinedCounting(h({}))).toBe(false);
  });

  it("keeps 400 days, pruned by the daily retention run", async () => {
    const today = todayISO();
    const insert = (day: string) => db().prepare("INSERT INTO venue_sales_counts (day, event, subject, count) VALUES (?, 'view', 'for-venues', 3)").run(day);
    await insert(addDays(today, -SALES_COUNT_DAYS_KEPT));
    await insert(addDays(today, -SALES_COUNT_DAYS_KEPT - 1));
    await pruneSalesCounts(today);
    expect((await rows()).map((r) => r.day)).toEqual([addDays(today, -SALES_COUNT_DAYS_KEPT)]);
    await insert(addDays(today, -SALES_COUNT_DAYS_KEPT - 5));
    await pruneOldData();
    expect((await rows()).map((r) => r.day)).toEqual([addDays(today, -SALES_COUNT_DAYS_KEPT)]);
  });
});

describe("POST /api/venue-sales/count", () => {
  it("counts a listed event with 204, sets no cookie, and keeps nothing about the request", async () => {
    const res = await send({ event: "view", subject: "for-venues" }, { cookie: "ms_session=abc; ms_lang=ms", "user-agent": "Secret Browser 1.0", "sec-fetch-site": "same-origin" });
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.text()).toBe("");
    expect(await rows()).toEqual([{ day: salesDay(), event: "view", subject: "for-venues", count: 1 }]);
    // Nothing of the request anywhere: no address, no browser, no cookie in any table.
    const dump = JSON.stringify(await db().prepare("SELECT * FROM venue_sales_counts").all());
    for (const secret of ["203.0.113", "Secret Browser", "abc"]) expect(dump).not.toContain(secret);
    expect(((await db().prepare("SELECT COUNT(*)::int AS n FROM rate_limits").get()) as { n: number }).n).toBe(0);
  });

  it("refuses anything not on the list with 400, and counts nothing", async () => {
    for (const bad of [{ event: "view", subject: "pricing" }, { event: "cta", subject: "somebody@example.my" }, { event: "view" }, [], "not json", "", JSON.stringify({ event: "view", subject: "for-venues", pad: "x".repeat(300) })]) {
      const res = await send(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
    expect(await rows()).toEqual([]);
  });

  it("answers 204 and counts nothing for Sec-GPC: 1, DNT: 1, or a request another site made", async () => {
    for (const headers of [{ "sec-gpc": "1" }, { dnt: "1" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }] as Record<string, string>[]) {
      const res = await send({ event: "view", subject: "for-venues" }, headers);
      expect(res.status).toBe(204);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
    expect(await rows()).toEqual([]);
  });

  it("is limited per address in memory, even where the other limits are shared", async () => {
    process.env.MYSENAM_RATE_LIMITS = "shared";
    try {
      const from = { "x-forwarded-for": "198.51.100.7" };
      const at = (headers: Record<string, string>) =>
        count(new NextRequest("http://localhost/api/venue-sales/count", { method: "POST", headers, body: JSON.stringify({ event: "cta", subject: "hero-fit" }) }));
      for (let i = 0; i < POLICIES.salesCount.limit; i++) expect((await at(from)).status).toBe(204);
      expect((await at(from)).status).toBe(429);
      expect(await total("cta", "hero-fit")).toBe(POLICIES.salesCount.limit);
      expect(((await db().prepare("SELECT COUNT(*)::int AS n FROM rate_limits").get()) as { n: number }).n).toBe(0);
    } finally {
      delete process.env.MYSENAM_RATE_LIMITS;
    }
  });

  it("is not there where the install is not a marketplace", async () => {
    delete process.env.MYSENAM_MARKETPLACE;
    expect((await send({ event: "view", subject: "for-venues" })).status).toBe(404);
    expect(await rows()).toEqual([]);
  });
});

describe("an application made", () => {
  let k = 0;
  const form = (fit?: unknown) => ({
    businessName: `Counted Hall ${++k}`,
    area: "Ipoh",
    address: `${k} Jalan Kira`,
    venuePhone: "0500000000",
    contactName: "Counted Owner",
    email: `counted.${k}@example.my`,
    password: "a long enough password",
    lat: 4.6 + k / 1000,
    lng: 101.08,
    ...(fit === undefined ? {} : { fit }),
  });
  const post = (payload: unknown) =>
    apply(new NextRequest("http://localhost/api/venue-applications", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `192.0.2.${k + 1}` }, body: JSON.stringify(payload) }));

  it("is counted once made, with or without a choice from the pages, and not when it is refused", async () => {
    expect((await post(form())).status).toBe(201);
    expect((await post(form({ v: 1, types: ["swimming"] }))).status).toBe(201);
    expect((await post({ ...form(), email: "not an address" })).status).toBe(400);
    expect(await total("register-done", "plain")).toBe(1);
    expect(await total("register-done", "fit")).toBe(1);
  });

  it("is never refused because it could not be counted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await db().prepare("ALTER TABLE venue_sales_counts RENAME TO venue_sales_counts_away").run();
    try {
      const res = await post(form());
      expect(res.status).toBe(201);
      expect(((await db().prepare("SELECT COUNT(*)::int AS n FROM venue_applications WHERE email = ?").get(`counted.${k}@example.my`)) as { n: number }).n).toBe(1);
    } finally {
      await db().prepare("ALTER TABLE venue_sales_counts_away RENAME TO venue_sales_counts").run();
    }
  });
});

describe("the platform owner's view", () => {
  const view = (cookie: string) => ownerView(new NextRequest("http://localhost/api/admin/venue-sales-counts", { headers: { cookie } }));

  it("gives the last 30 days' totals by event and subject, and by day", async () => {
    const today = salesDay();
    const put = (day: string, event: string, subject: string, c: number) =>
      db().prepare("INSERT INTO venue_sales_counts (day, event, subject, count) VALUES (?, ?, ?, ?)").run(day, event, subject, c);
    await put(today, "view", "for-venues", 5);
    await put(addDays(today, -1), "view", "for-venues", 4);
    await put(addDays(today, -1), "view", "swimming", 2);
    await put(addDays(today, -29), "cta", "hero-setup", 3);
    await put(addDays(today, -30), "cta", "hero-setup", 100); // a day too old for the table
    await put(today, "register-done", "fit", 1);

    const report = await salesCounts();
    expect(report.from).toBe(addDays(today, -29));
    expect(report.to).toBe(today);
    expect(report.totals).toEqual([
      { event: "view", subject: "for-venues", count: 9 },
      { event: "view", subject: "swimming", count: 2 },
      { event: "cta", subject: "hero-setup", count: 3 },
      { event: "register-done", subject: "fit", count: 1 },
    ]);
    expect(report.days.map((d) => d.day)).toEqual([today, addDays(today, -1), addDays(today, -29)]);
    expect(report.days[1].counts).toEqual({ view: 6, cta: 0, fit: 0, "register-start": 0, "register-done": 0 });

    const res = await view(ownerCookie);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totals).toEqual(report.totals);
    expect(body.daysShown).toBe(30);
  });

  it("is the platform owner's alone: a venue's manager and front desk are refused", async () => {
    expect((await view(managerCookie)).status).toBe(403);
    expect((await view(deskCookie)).status).toBe(403);
    expect((await view("")).status).toBe(401);
  });
});
