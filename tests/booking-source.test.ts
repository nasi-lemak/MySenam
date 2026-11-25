import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createApiKey } from "../src/lib/api-keys";
import { choiceOnly } from "../src/lib/booking-address";
import { onlineSource, readTag, readVia, sourceFor, sourceQuery, withSource } from "../src/lib/booking-source";
import { addBranches } from "../src/lib/business-reports";
import { getDb } from "../src/lib/db";
import { bookingsTable } from "../src/lib/export";
import { setHouseRules } from "../src/lib/house-rules";
import { platformOverview } from "../src/lib/platform-overview";
import { venueReport } from "../src/lib/reports";
import { createResources } from "../src/lib/resources";
import { createBookingSeries, createVenue, setPaymentStatus } from "../src/lib/store";
import { saveStorefront } from "../src/lib/storefront";
import { addDays, todayISO } from "../src/lib/time";
import { venueBookingUrl } from "../src/lib/venue-link";
import * as apiBookings from "../src/app/api/v1/bookings/route";
import * as bookingsRoute from "../src/app/api/bookings/route";

/**
 * Where each booking came from (docs/features/reporting.md#where-bookings-came-from; migration 0386): the channel
 * set where it is known for certain (the counter and the API by who books, online by the link, checked), the venue's
 * own campaign tag, and the reports, the export and the platform overview split by it. A channel changes no price.
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
const at = (h: number) => h * 60;
let n = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;

type Answer = { status: number; body: Record<string, unknown> & { code?: string; booking?: { id: number; code: string; totalPrice: number } } };

const req = (url: string, cookie: string | null, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify(body),
  });
const form = async (body: Record<string, unknown>, opts: { cookie?: string; host?: string } = {}): Promise<Answer> => {
  const res = await bookingsRoute.POST(req(`http://${opts.host ?? "localhost"}/api/bookings`, opts.cookie ?? null, body, opts.host ? { host: opts.host } : {}));
  return { status: res.status, body: await res.json() };
};
const slot = (courtId: number, date: string, h: number, extra: Record<string, unknown> = {}) => ({
  courtId,
  date,
  start: at(h),
  end: at(h + 1),
  name: "Test Customer",
  phone: phone(),
  ...extra,
});
const sourceOf = async (code: string) =>
  (await getDb().prepare("SELECT came_from AS source, campaign_tag AS tag, total_price::float AS price FROM bookings WHERE code = ?").get(code)) as {
    source: string | null;
    tag: string | null;
    price: number;
  };

let venue: number;
let court: number;
let other: number;
let otherCourt: number;
let deskCookie: string;
let apiKey: string;

beforeAll(async () => {
  const make = async (name: string, ph: string) => {
    const v = await createVenue({ name, area: "Cheras", address: "x", phone: ph, openMin: at(7), closeMin: at(23) });
    if (!v.ok) throw new Error("venue");
    expect((await setHouseRules(v.venue.id, { aheadDays: 45 })).ok).toBe(true);
    return v.venue.id;
  };
  const resource = async (venueId: number) => {
    const r = await createResources({ venueId, sport: "badminton", name: "Court 1", offPeakRate: 20, peakRate: 20, capacity: 1 });
    if (!r.ok) throw new Error(r.error);
    return r.courts[0].id;
  };
  venue = await make("Source Hall", "0312977001");
  other = await make("Storefront Hall", "0312977002");
  court = await resource(venue);
  otherCourt = await resource(other);
  const desk = await createAdmin({ name: "Dina Desk", email: `dina${++n}@src.test`, password: "a long enough password", venueId: venue, role: "desk" });
  if (!desk.ok) throw new Error(desk.error);
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  const key = await createApiKey(venue, { name: "Venue system", scope: "write", ownership: "venue" }, desk.admin.id);
  if (!key.ok) throw new Error("key");
  apiKey = key.key;
  const front = await saveStorefront({ hostname: "storefronthall.com", name: "Storefront Hall", venueIds: [other] });
  if (!front.ok) throw new Error(front.error);
});

describe("what a link may say, checked", () => {
  it("takes only the channels a link may say, and a tag of letters, digits, - and _, lower-cased, up to 40", () => {
    expect(readVia("marketplace")).toBe("marketplace");
    expect(readVia(["venue_link", "shared"])).toBe("venue_link");
    // The counter and the API are known server-side, never from a link.
    for (const bad of ["counter", "api", "other", "MARKETPLACE", "", undefined, 3]) expect(readVia(bad)).toBeNull();
    expect(readTag("Poster-June_2")).toBe("poster-june_2");
    expect(readTag("a".repeat(40))).toBe("a".repeat(40));
    for (const bad of ["a".repeat(41), "has space", "e@mail", "ünï", "", null, 7]) expect(readTag(bad)).toBeNull();
  });

  it("online: the venue's storefront is its own link whatever is said; the tag only with the venue's own link", () => {
    expect(onlineSource({ via: "marketplace", tag: "x" })).toEqual({ channel: "marketplace", tag: null });
    expect(onlineSource({ via: "venue_link", tag: "Insta" })).toEqual({ channel: "venue_link", tag: "insta" });
    expect(onlineSource({ via: "counter" })).toEqual({ channel: "other", tag: null });
    expect(onlineSource({})).toEqual({ channel: "other", tag: null });
    expect(onlineSource({ via: "marketplace", tag: "door", onStorefront: true })).toEqual({ channel: "venue_link", tag: "door" });
  });

  it("the counter and the API by who books, whatever is given; an import's other kept", () => {
    expect(sourceFor("staff", { channel: "marketplace", tag: null })).toEqual({ channel: "counter", tag: null });
    expect(sourceFor("staff")).toEqual({ channel: "counter", tag: null });
    expect(sourceFor("staff", { channel: "other", tag: null })).toEqual({ channel: "other", tag: null });
    expect(sourceFor("api", { channel: "venue_link", tag: "x" })).toEqual({ channel: "api", tag: null });
    expect(sourceFor("customer", { channel: "counter", tag: null })).toEqual({ channel: "other", tag: null });
    expect(sourceFor("customer", { channel: "shared", tag: "x" })).toEqual({ channel: "shared", tag: null });
    expect(sourceFor("customer")).toEqual({ channel: "other", tag: null });
  });

  it("links say where they are from, after any query they have, and a sign-in keeps it", async () => {
    expect(sourceQuery("venue_link", "Poster")).toBe("via=venue_link&c=poster");
    expect(sourceQuery("marketplace", "poster")).toBe("via=marketplace");
    expect(withSource("/venue/3?date=2026-12-01#entry", "marketplace")).toBe("/venue/3?date=2026-12-01&via=marketplace#entry");
    expect(withSource("/venue/3", "shared")).toBe("/venue/3?via=shared");
    expect(await venueBookingUrl(venue)).toBe(`https://book.example.my/venue/${venue}`);
    expect(await venueBookingUrl(venue, { tag: "Poster-June" })).toBe(`https://book.example.my/venue/${venue}?via=venue_link&c=poster-june`);
    expect(await venueBookingUrl(venue, { tag: "not a tag" })).toBe(`https://book.example.my/venue/${venue}?via=venue_link`);
    expect(choiceOnly({ date: "2026-12-01", via: "venue_link", c: "Door", other: "x" })).toBe("?date=2026-12-01&via=venue_link&c=door");
    expect(choiceOnly({ via: "counter", c: "no good" })).toBe("");
  });
});

describe("each booking keeps where it came from", () => {
  it("online by the link, checked; nothing said, or something not on the list, is other; the price is the same", async () => {
    const plain = await form(slot(court, day(2), 8));
    expect(plain.status).toBe(201);
    expect(await sourceOf(plain.body.booking!.code)).toMatchObject({ source: "other", tag: null });
    const found = await form(slot(court, day(2), 9, { via: "marketplace", tag: "sneaky" }));
    expect(await sourceOf(found.body.booking!.code)).toMatchObject({ source: "marketplace", tag: null });
    const poster = await form(slot(court, day(2), 10, { via: "venue_link", tag: "Poster-June" }));
    expect(await sourceOf(poster.body.booking!.code)).toMatchObject({ source: "venue_link", tag: "poster-june" });
    const shared = await form(slot(court, day(2), 11, { via: "shared" }));
    expect(await sourceOf(shared.body.booking!.code)).toMatchObject({ source: "shared", tag: null });
    // A customer saying the counter or the API is not believed, and a tag that is not one is dropped.
    const lying = await form(slot(court, day(2), 12, { via: "counter", tag: "x y" }));
    expect(await sourceOf(lying.body.booking!.code)).toMatchObject({ source: "other", tag: null });
    const odd = await form(slot(court, day(2), 13, { via: "venue_link", tag: "<script>" }));
    expect(await sourceOf(odd.body.booking!.code)).toMatchObject({ source: "venue_link", tag: null });
    // No price or permission rides on it.
    const prices = await Promise.all([plain, found, poster, shared, lying, odd].map(async (a) => (await sourceOf(a.body.booking!.code)).price));
    expect(new Set(prices).size).toBe(1);
  });

  it("on the venue's storefront, its own link, whatever the body says", async () => {
    const made = await form(slot(otherCourt, day(3), 9, { via: "marketplace", tag: "Window" }), { host: "storefronthall.com" });
    expect(made.status).toBe(201);
    expect(await sourceOf(made.body.booking!.code)).toMatchObject({ source: "venue_link", tag: "window" });
  });

  it("the counter's by who books, whatever the body says; the API's by its key", async () => {
    const walkIn = await form(slot(court, day(3), 14, { via: "marketplace", tag: "x" }), { cookie: deskCookie });
    expect(walkIn.status).toBe(201);
    expect(await sourceOf(walkIn.body.booking!.code)).toMatchObject({ source: "counter", tag: null });
    const res = await apiBookings.POST(req("http://localhost/api/v1/bookings", null, { ...slot(court, day(3), 15), via: "venue_link" }, { authorization: `Bearer ${apiKey}` }));
    expect(res.status).toBe(201);
    const code = ((await res.json()) as { booking: { code: string } }).booking.code;
    expect(await sourceOf(code)).toMatchObject({ source: "api", tag: null });
  });

  it("brought across by an import (staff, other), kept as other; the database refuses a channel or tag not on the list", async () => {
    const made = await createBookingSeries({ courtId: court, date: day(4), start: at(8), end: at(9), weeks: 1, name: "Imported", phone: phone(), by: "staff", source: { channel: "other", tag: null } });
    if (!made.ok) throw new Error(made.error);
    expect(await sourceOf(made.bookings[0].code)).toMatchObject({ source: "other", tag: null });
    const id = made.bookings[0].id;
    await expect(getDb().prepare("UPDATE bookings SET came_from = 'facebook' WHERE id = ?").run(id)).rejects.toThrow();
    await expect(getDb().prepare("UPDATE bookings SET campaign_tag = 'x' WHERE id = ?").run(id)).rejects.toThrow();
  });
});

describe("the reports split by it", () => {
  it("counts, booked value and what was collected by channel and by the venue's own tags; older bookings not recorded", async () => {
    // A booking from before channels were kept: left NULL, shown as not recorded, never guessed.
    const old = await createBookingSeries({ courtId: court, date: day(5), start: at(8), end: at(9), weeks: 1, name: "Old", phone: phone() });
    if (!old.ok) throw new Error(old.error);
    await getDb().prepare("UPDATE bookings SET came_from = NULL WHERE id = ?").run(old.bookings[0].id);
    const poster = await form(slot(court, day(5), 9, { via: "venue_link", tag: "poster" }));
    expect((await setPaymentStatus(poster.body.booking!.code, true, "cash")).ok).toBe(true);

    const report = (await venueReport(venue, day(0), day(10)))!;
    const line = (c: string) => report.bySource.find((l) => l.channel === c);
    expect(line("unrecorded")).toMatchObject({ bookings: 1, expected: 20 });
    // Day 2: two venue_link; day 5: one more. Day 4: the import.
    expect(line("venue_link")).toMatchObject({ bookings: 3, expected: 60, collected: 20 });
    expect(line("marketplace")).toMatchObject({ bookings: 1, expected: 20, collected: 0 });
    expect(line("counter")).toMatchObject({ bookings: 1 });
    expect(line("api")).toMatchObject({ bookings: 1 });
    expect(line("other")).toMatchObject({ bookings: 3 });
    // In the list's order, the not recorded last; every confirmed booking in exactly one line.
    expect(report.bySource.map((l) => l.channel)).toEqual(["marketplace", "venue_link", "shared", "counter", "api", "other", "unrecorded"]);
    expect(report.bySource.reduce((s, l) => s + l.bookings, 0)).toBe(report.bookings.confirmed);
    expect(report.byTag).toEqual([
      { tag: "poster", bookings: 1, expected: 20, collected: 20 },
      { tag: "poster-june", bookings: 1, expected: 20, collected: 0 },
    ]);

    // All branches: added line by line.
    const both = addBranches([{ report, previous: null }, { report, previous: null }]);
    expect(both.bySource.find((l) => l.channel === "venue_link")).toMatchObject({ bookings: 6, expected: 120, collected: 40 });
    expect(both.byTag[0]).toMatchObject({ tag: "poster", bookings: 2 });
  });

  it("the bookings export has where each came from and its tag", async () => {
    const table = await bookingsTable(venue, day(0), day(10));
    const came = table.header.indexOf("Came from");
    const tag = table.header.indexOf("Campaign tag");
    expect(came).toBeGreaterThan(0);
    const cells = table.rows.map((r) => [r[came], r[tag]]);
    expect(cells).toContainEqual(["Venue's own link", "poster-june"]);
    expect(cells).toContainEqual(["Marketplace search", ""]);
    expect(cells).toContainEqual(["Counter", ""]);
    expect(cells).toContainEqual(["Not recorded", ""]);
  });

  it("the platform overview says how many of a venue's month came through MySenam's own search", async () => {
    const row = (await platformOverview()).find((v) => v.id === venue)!;
    expect(row.marketplace30).toBe(1);
    expect(row.bookings30).toBeGreaterThan(row.marketplace30);
  });
});
