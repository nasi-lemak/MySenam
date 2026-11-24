import dns from "dns";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { authenticateAdmin, ensureBootstrapAdmin, getAdminById, type Admin } from "../src/lib/admin-auth";
import { CHANGES_KEPT_DAYS, changesCursor } from "../src/lib/api-changes";
import { createApiKey, listApiKeys } from "../src/lib/api-keys";
import { getDb } from "../src/lib/db";
import { createOutage } from "../src/lib/outages";
import { blockSlots, cancelClassSession, checkIn, createBooking, createClassSessions, createCourt, createVenue, setNoShow } from "../src/lib/store";
import { standingTestBookings } from "../src/lib/test-bookings";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament } from "../src/lib/tournaments";
import { addEndpoint, deliverWebhooks, listEndpoints, sweepWebhookEvents, transport } from "../src/lib/webhooks";
import { GET as occupancyGet } from "../src/app/api/v1/occupancy/route";
import { GET as changesGet } from "../src/app/api/v1/changes/route";
import { GET as bookingsGet, POST as bookingsPost } from "../src/app/api/v1/bookings/route";
import { GET as bookingGet } from "../src/app/api/v1/bookings/[code]/route";
import { POST as cancelPost } from "../src/app/api/v1/bookings/[code]/cancel/route";
import { GET as waitlistGet, POST as waitlistPost } from "../src/app/api/v1/waitlist/route";

/**
 * Lights and doors on the public API (the team's decisions of 23 November 2026; ADR 0090's amendment): what else occupies a court
 * reaches a lights controller as `occupancy.*` events and `GET /occupancy`, a device without webhooks follows `GET /changes`, an
 * occupancy key sees nobody, arrivals and no-shows are events, and a test key's bookings are tests.
 */

let owner: Admin;
let venueId: number;
let courtA: number;
let courtB: number;
let courtC: number;
let courtD: number;
let readKey: string;
let occKey: string;
let writeKey: string;
let testKey: string;
let ip = 1;
let n = 0;
const day = addDays(todayISO(), 5);

const call = (url: string, key: string, init: { method?: string; body?: unknown } = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++ % 250}` },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
const params = (code: string) => ({ params: Promise.resolve({ code }) });
const changes = async (key: string, after?: string) => {
  const res = await changesGet(call(`/api/v1/changes${after ? `?after=${after}` : ""}`, key));
  return { status: res.status, body: await res.json() };
};
const deliveries = async (endpointId: number) =>
  ((await getDb().prepare("SELECT payload FROM webhook_deliveries WHERE endpoint_id = ? ORDER BY id").all(endpointId)) as { payload: string }[]).map(
    (d) => JSON.parse(d.payload) as { id: string; type: string; test: boolean; data: Record<string, Record<string, unknown>> }
  );
async function book(courtId: number, hour: number, date = day): Promise<{ id: number; code: string }> {
  const made = await createBooking({ courtId, date, hours: [hour], name: `Lamp Tan ${++n}`, phone: `0125${String(n).padStart(6, "0")}`, email: `lamp${n}@example.my` });
  if (!made.ok) throw new Error(made.error);
  return { id: made.booking.id, code: made.booking.code };
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  owner = (await getAdminById((await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id))!;
  const v = await createVenue({ name: "Lights Arena", area: "PJ", address: "1 Jalan Lampu", phone: "0388882000", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  // Live, so its bookings are real ones (a draft venue's are tests).
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
  const ids: number[] = [];
  for (const name of ["Court A", "Court B", "Court C", "Court D"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    ids.push(c.court.id);
  }
  [courtA, courtB, courtC, courtD] = ids;
  const keys = await Promise.all([
    createApiKey(venueId, { name: "Desk screen", scope: "read" }, null),
    createApiKey(venueId, { name: "Lights", scope: "occupancy" }, null),
    createApiKey(venueId, { name: "Website", scope: "write" }, null),
    createApiKey(venueId, { name: "Integrator trying it", scope: "write", test: true }, null),
  ]);
  for (const k of keys) if (!k.ok) throw new Error(k.error);
  [readKey, occKey, writeKey, testKey] = keys.map((k) => (k.ok ? k.key : ""));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("what occupies a court, for a lights controller", () => {
  let devices: number;
  let bookingsOnly: number;
  let cursor: string;
  let classId: number;

  it("tells of a class, a block, an outage and a competition's held time as they are made, changed and cancelled", async () => {
    const all = await addEndpoint(venueId, "https://hooks.example.com/lights", { adminId: owner.id, ownership: "venue" });
    const old = await addEndpoint(venueId, "https://hooks.example.com/old", { adminId: owner.id, ownership: "venue", deviceEvents: false });
    if (!all.ok || !old.ok) throw new Error("endpoint");
    devices = all.endpoint.id;
    bookingsOnly = old.endpoint.id;
    expect(all.endpoint.deviceEvents).toBe(true);
    expect(old.endpoint.deviceEvents).toBe(false);
    await sweepWebhookEvents();
    cursor = (await changes(readKey)).body.next;

    const cls = await createClassSessions({ courtId: courtA, name: "Coach Ahmad's juniors", instructor: "Ahmad bin Ali", date: day, start: 18 * 60, end: 19 * 60, capacity: 1, price: 15 });
    if (!cls.ok) throw new Error(cls.error);
    classId = cls.classes[0].id;
    expect(await blockSlots(courtB, day, { start: 7 * 60, end: 8 * 60 }, "Birthday party for Siti")).toMatchObject({ ok: true });
    expect(await createOutage({ courtId: courtD, startsOn: addDays(day, 2), endsOn: addDays(day, 2), reason: "Resurfacing", adminId: owner.id })).toMatchObject({ ok: true });
    const cup = await createTournament(
      { venueId, name: "Lights Cup", sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: addDays(day, 1), endsOn: addDays(day, 1), startHour: 9, endHour: 12, courtIds: [courtC] } as never,
      owner.id
    );
    expect(cup.ok, JSON.stringify(cup)).toBe(true);
    await sweepWebhookEvents();

    const sent = await deliveries(devices);
    const created = sent.filter((e) => e.type === "occupancy.created").map((e) => e.data.occupancy);
    expect(created.map((o) => o.kind).sort()).toEqual(["block", "class", "competition", "outage"]);
    const klass = created.find((o) => o.kind === "class")!;
    expect(klass).toMatchObject({ ref: `class-${classId}`, status: "active", courtId: courtA, courtName: "Court A", bufferBeforeMinutes: 0, bufferAfterMinutes: 0, places: null, wholeCourt: true });
    expect(Date.parse(klass.endsAt as string) - Date.parse(klass.startsAt as string)).toBe(3_600_000);
    expect(created.find((o) => o.kind === "outage")!.courtId).toBe(courtD);
    expect(created.find((o) => o.kind === "competition")!.courtId).toBe(courtC);
    // Never who: no class title or instructor, no block's reason.
    const text = JSON.stringify(sent);
    for (const word of ["Ahmad", "Siti", "Birthday", "Resurfacing", "Lights Cup"]) expect(text).not.toContain(word);
    // An address added before these events hears of bookings only.
    expect((await deliveries(bookingsOnly)).filter((e) => e.type.startsWith("occupancy."))).toEqual([]);

    // The class moved an hour later (as a class move rewrites its claims): changed. Then cancelled.
    await getDb()
      .prepare("UPDATE claims SET during = tstzrange(lower(during) + interval '1 hour', upper(during) + interval '1 hour'), occupied = tstzrange(lower(occupied) + interval '1 hour', upper(occupied) + interval '1 hour') WHERE class_id = ?")
      .run(classId);
    await sweepWebhookEvents();
    expect((await cancelClassSession(classId)).ok).toBe(true);
    await sweepWebhookEvents();
    await sweepWebhookEvents();
    const later = (await deliveries(devices)).slice(sent.length);
    expect(later.map((e) => [e.type, e.data.occupancy?.ref])).toEqual([
      ["occupancy.changed", `class-${classId}`],
      ["occupancy.cancelled", `class-${classId}`],
    ]);
    expect(later[1].data.occupancy.status).toBe("cancelled");
    expect(Date.parse(later[0].data.occupancy.startsAt as string)).toBe(Date.parse(klass.startsAt as string) + 3_600_000);
  });

  it("gives the same for a window through GET /occupancy, a page at a time, to occupancy and read keys only", async () => {
    const url = `/api/v1/occupancy?from=${day}&to=${addDays(day, 2)}`;
    const all = await (await occupancyGet(call(url, occKey))).json();
    expect(all.occupancy.map((o: { kind: string }) => o.kind).sort()).toEqual(["block", "competition", "outage"]);
    expect(all.next).toBeNull();
    const first = await (await occupancyGet(call(`${url}&limit=2`, readKey))).json();
    expect(first.occupancy).toHaveLength(2);
    const second = await (await occupancyGet(call(`${url}&limit=2&after=${first.next}`, readKey))).json();
    expect(second).toMatchObject({ next: null });
    expect([...first.occupancy, ...second.occupancy].map((o: { ref: string }) => o.ref)).toEqual(all.occupancy.map((o: { ref: string }) => o.ref));
    const one = await (await occupancyGet(call(`${url}&courtId=${courtB}`, occKey))).json();
    expect(one.occupancy).toEqual([expect.objectContaining({ kind: "block", courtId: courtB })]);
    const avail = await createApiKey(venueId, { name: "Widget", scope: "availability" }, null);
    if (!avail.ok) throw new Error(avail.error);
    expect((await occupancyGet(call(url, avail.key))).status).toBe(403);
    expect((await changesGet(call("/api/v1/changes", avail.key))).status).toBe(403);
    expect((await occupancyGet(call(`/api/v1/occupancy?from=${day}&to=${addDays(day, 40)}`, occKey))).status).toBe(400);
  });

  it("follows the same events in order through GET /changes, with a cursor, and refuses a week-old cursor with where to start again", async () => {
    const read = await changes(readKey, cursor);
    expect(read.status).toBe(200);
    const sent = await deliveries(devices);
    // The webhooks' events, in the order they were sent, with the same ids.
    expect(read.body.events.map((e: { id: string }) => e.id)).toEqual(sent.map((e) => e.id));
    expect(read.body.events.map((e: { type: string }) => e.type)).toEqual(sent.map((e) => e.type));
    expect(read.body.more).toBe(false);
    // Nothing new since: no events, and a cursor to keep going from.
    const again = await changes(readKey, read.body.next);
    expect(again.body.events).toEqual([]);
    // A page at a time.
    const two = await (await changesGet(call(`/api/v1/changes?after=${cursor}&limit=2`, readKey))).json();
    expect(two.events).toHaveLength(2);
    expect(two.more).toBe(true);
    const rest = await changes(readKey, two.next);
    expect([...two.events, ...rest.body.events].map((e: { id: string }) => e.id)).toEqual(sent.map((e) => e.id));
    // Older than the log keeps: 410, start again.
    const stale = await changes(readKey, changesCursor(0, new Date(Date.now() - (CHANGES_KEPT_DAYS + 1) * 86_400_000)));
    expect(stale).toMatchObject({ status: 410, body: { code: "CURSOR_EXPIRED" } });
    expect(stale.body.error).toContain("/bookings and /occupancy");
    expect((await changes(readKey, "not-a-cursor")).status).toBe(400);
  });
});

describe("an occupancy key", () => {
  it("sees courts, times and states, never who booked", async () => {
    const start = (await changes(occKey)).body.next;
    const b = await book(courtA, 10);
    await sweepWebhookEvents();
    const listed = await (await bookingsGet(call(`/api/v1/bookings?from=${day}&to=${day}`, occKey))).json();
    const mine = listed.bookings.find((x: { ref: string }) => x.ref === `booking-${b.id}`);
    expect(mine).toMatchObject({ status: "confirmed", courtId: courtA, test: false, arrivedAt: null, noShow: false });
    expect(mine.startsAt).toMatch(/Z$/);
    const feed = await changes(occKey, start);
    expect(feed.body.events.map((e: { type: string }) => e.type)).toEqual(["booking.created"]);
    expect(feed.body.events[0].data.booking).toMatchObject({ ref: `booking-${b.id}`, courtId: courtA, status: "confirmed" });
    for (const seen of [JSON.stringify(listed), JSON.stringify(feed.body)]) {
      for (const personal of ["Lamp Tan", "lamp", "0125", b.code, "totalPrice", "participants"]) expect(seen).not.toContain(personal);
    }
    // The same event to a read key carries the booking as the API gives it.
    const full = await changes(readKey, start);
    expect(full.body.events[0].id).toBe(feed.body.events[0].id);
    expect(full.body.events[0].data.booking).toMatchObject({ code: b.code, name: expect.stringContaining("Lamp Tan") });
    // Nothing personal by its code, the waiting lists, or a write.
    expect((await bookingGet(call(`/api/v1/bookings/${b.code}`, occKey), params(b.code))).status).toBe(403);
    expect((await waitlistGet(call(`/api/v1/waitlist?date=${day}`, occKey))).status).toBe(403);
    expect(occKey.startsWith("ms_o_")).toBe(true);
  });
});

describe("arrivals and no-shows", () => {
  it("are events, and fields on the API's booking", async () => {
    const today = todayISO();
    // Two bookings already under way today (moved there before anything was told of them).
    const came = await book(courtB, 9);
    const missed = await book(courtB, 11);
    await getDb().prepare("UPDATE bookings SET date = ?, start_min = 0, end_min = 2880 WHERE id = ?").run(today, came.id);
    await getDb().prepare("UPDATE bookings SET date = ?, start_min = 0, end_min = 60 WHERE id = ?").run(today, missed.id);
    await sweepWebhookEvents();
    const before = (await deliveries(0 + (await listEndpoints(venueId))[0].id)).length;
    const arrived = await checkIn(came.code);
    expect(arrived.ok, JSON.stringify(arrived)).toBe(true);
    expect((await setNoShow(missed.code, true)).ok).toBe(true);
    await sweepWebhookEvents();
    await sweepWebhookEvents();
    const [devices, bookingsOnly] = await listEndpoints(venueId);
    const sent = (await deliveries(devices.id)).slice(before);
    expect(sent.map((e) => [e.type, e.data.booking.code])).toEqual([
      ["booking.arrived", came.code],
      ["booking.no_show", missed.code],
    ]);
    expect(sent[0].data.booking.arrivedAt).toMatch(/Z$/);
    expect(sent[1].data.booking.noShow).toBe(true);
    expect((await deliveries(bookingsOnly.id)).some((e) => e.type === "booking.arrived" || e.type === "booking.no_show")).toBe(false);
    const api = (await (await bookingGet(call(`/api/v1/bookings/${came.code}`, readKey), params(came.code))).json()).booking;
    expect(api.arrivedAt).toBe(sent[0].data.booking.arrivedAt);
  });

  it("are not told of for arrivals made before the sweep knew of them", async () => {
    // A state written before arrivals were compared has no `a`: it is not taken to say the booking had not arrived.
    const b = await book(courtD, 14);
    await sweepWebhookEvents();
    await getDb().prepare("UPDATE webhook_seen SET state = (state::jsonb - 'a' - 'n')::text WHERE booking_id = ?").run(b.id);
    await getDb().prepare("INSERT INTO check_ins (booking_id) VALUES (?)").run(b.id);
    const count = (await getDb().prepare("SELECT COUNT(*) AS n FROM api_changes WHERE type = 'booking.arrived'").get()) as { n: number | string };
    await sweepWebhookEvents();
    expect((await getDb().prepare("SELECT COUNT(*) AS n FROM api_changes WHERE type = 'booking.arrived'").get()) as { n: number | string }).toEqual(count);
  });
});

describe("a test key", () => {
  it("is a write key only, and is shown as a test key", async () => {
    expect(await createApiKey(venueId, { name: "Nope", scope: "read", test: true }, null)).toMatchObject({ ok: false });
    const listed = await listApiKeys(venueId);
    expect(listed.find((k) => k.name === "Integrator trying it")).toMatchObject({ scope: "write", test: true });
    expect(listed.find((k) => k.name === "Website")).toMatchObject({ test: false });
  });

  it("books test bookings at a live venue: flagged, never messaged, listed for clearing, sent with test: true", async () => {
    const before = (await deliveries((await listEndpoints(venueId))[0].id)).length;
    const res = await bookingsPost(call("/api/v1/bookings", testKey, { method: "POST", body: { courtId: courtA, date: day, hours: [8], name: "Try Out", phone: "0129990001", email: "try@example.my" } }));
    expect(res.status).toBe(201);
    const { booking } = await res.json();
    expect(booking.test).toBe(true);
    const messages = (await getDb().prepare("SELECT m.status, m.last_error FROM messages m JOIN bookings b ON b.id = m.booking_id WHERE b.code = ?").all(booking.code)) as {
      status: string;
      last_error: string | null;
    }[];
    expect(messages.every((m) => m.status === "abandoned")).toBe(true);
    expect((await standingTestBookings(venueId)).bookings.map((b) => b.code)).toContain(booking.code);
    // A write key's booking is real, and told.
    const real = await (await bookingsPost(call("/api/v1/bookings", writeKey, { method: "POST", body: { courtId: courtA, date: day, hours: [9], name: "Real Person", phone: "0129990002", email: "real@example.my" } }))).json();
    expect(real.booking.test).toBe(false);
    const told = (await getDb().prepare("SELECT m.status FROM messages m JOIN bookings b ON b.id = m.booking_id WHERE b.code = ?").all(real.booking.code)) as { status: string }[];
    expect(told.some((m) => m.status !== "abandoned")).toBe(true);

    await sweepWebhookEvents();
    const sent = (await deliveries((await listEndpoints(venueId))[0].id)).slice(before);
    expect(sent.find((e) => e.data.booking?.code === booking.code)).toMatchObject({ type: "booking.created", test: true });
    expect(sent.find((e) => e.data.booking?.code === real.booking.code)).toMatchObject({ type: "booking.created", test: false });

    // It touches no real booking, nor the waiting lists; its own test it may cancel, telling nobody.
    expect((await cancelPost(call(`/api/v1/bookings/${real.booking.code}/cancel`, testKey, { method: "POST" }), params(real.booking.code))).status).toBe(409);
    expect((await waitlistPost(call("/api/v1/waitlist", testKey, { method: "POST", body: { courtId: courtA, date: day, start: 540, end: 600, name: "Q", phone: "0129990003" } }))).status).toBe(409);
    const cancelled = await cancelPost(call(`/api/v1/bookings/${booking.code}/cancel`, testKey, { method: "POST" }), params(booking.code));
    expect((await cancelled.json()).booking.status).toBe("cancelled");
    const after = (await getDb().prepare("SELECT m.status FROM messages m JOIN bookings b ON b.id = m.booking_id WHERE b.code = ?").all(booking.code)) as { status: string }[];
    expect(after.every((m) => m.status === "abandoned")).toBe(true);
    // Stray deliveries off the stand-in receiver, as the other tests do.
    vi.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
    vi.spyOn(transport, "post").mockResolvedValue(200);
    await deliverWebhooks();
  });
});
