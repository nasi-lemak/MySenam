import crypto from "crypto";
import dns from "dns";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin, getAdminById, type Admin } from "../src/lib/admin-auth";
import { listActivity } from "../src/lib/activity";
import { apiCaller, createApiKey, listApiKeys, rotateApiKey, stopOldApiKey } from "../src/lib/api-keys";
import { setCourtParts } from "../src/lib/court-links";
import { getDb } from "../src/lib/db";
import { releaseExpiredHolds } from "../src/lib/holds";
import { bookingsPage } from "../src/lib/public-api";
import { createBooking, createCourt, createVenue, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { addEndpoint, deliverWebhooks, listEndpoints, rotateEndpointSecret, stopOldSecret, sweepWebhookEvents, transport } from "../src/lib/webhooks";
import { GET as venueGet } from "../src/app/api/v1/venue/route";
import { GET as bookingsGet } from "../src/app/api/v1/bookings/route";
import { GET as bookingGet } from "../src/app/api/v1/bookings/[code]/route";
import { POST as integrationsPost } from "../src/app/api/admin/integrations/route";

/**
 * The public API and webhooks for a venue's own devices and systems (a lights or door controller, a desk screen): the webhook's booking is
 * the API's, held and test bookings say so, bookings come a page at a time, a rotated key or signing secret keeps working for a day, and
 * the venue says which courts share a floor and when it is staffed.
 */

let owner: Admin;
let venueId: number;
let otherVenueId: number;
let courtA: number;
let courtB: number;
let otherCourt: number;
let readKey: string;
let n = 0;
let ip = 1;
const day = addDays(todayISO(), 5);

const call = (url: string, key: string) =>
  new NextRequest(`http://localhost${url}`, { headers: { authorization: `Bearer ${key}`, "x-forwarded-for": `198.51.100.${ip++ % 250}` } });
const params = (code: string) => ({ params: Promise.resolve({ code }) });
async function book(courtId: number, hour: number): Promise<{ id: number; code: string }> {
  const made = await createBooking({ courtId, date: day, hours: [hour], name: `Device Tan ${++n}`, phone: `0124${String(n).padStart(6, "0")}` });
  if (!made.ok) throw new Error(made.error);
  return { id: made.booking.id, code: made.booking.code };
}
async function status(key: string): Promise<number> {
  const caller = await apiCaller(new NextRequest("http://localhost/api/v1/venue", { headers: { authorization: `Bearer ${key}`, "x-forwarded-for": `203.0.113.${ip++ % 250}` } }));
  return caller instanceof NextResponse ? caller.status : 200;
}
const hmac = (secret: string, at: string, body: string) => crypto.createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
/** What a receiver reads from the signature header: the time and every `v1`. */
function readSignature(header: string): { t: string; v1: string[] } {
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  return { t: parts.find(([k]) => k === "t")![1], v1: parts.filter(([k]) => k === "v1").map(([, v]) => v) };
}
function receiver() {
  vi.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
  const got: { url: string; body: string; sig: string }[] = [];
  vi.spyOn(transport, "post").mockImplementation(async (url, headers, body) => {
    got.push({ url: url.toString(), body, sig: headers["MySenam-Signature"] });
    return 200;
  });
  return got;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  owner = (await getAdminById((await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id))!;
  const v = await createVenue({ name: "Device Arena", area: "PJ", address: "1 Jalan Lampu", phone: "0388881000", openMin: 7 * 60, closeMin: 23 * 60 });
  const o = await createVenue({ name: "Elsewhere Arena", area: "PJ", address: "2 Jalan Lain", phone: "0388881001" });
  if (!v.ok || !o.ok) throw new Error("venue");
  venueId = v.venue.id;
  otherVenueId = o.venue.id;
  // Live, so its bookings are real ones (a draft venue's are tests).
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
  const a = await createCourt({ venueId, name: "Court A", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  const b = await createCourt({ venueId, name: "Court B", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  const x = await createCourt({ venueId: otherVenueId, name: "Court X", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!a.ok || !b.ok || !x.ok) throw new Error("court");
  courtA = a.court.id;
  courtB = b.court.id;
  otherCourt = x.court.id;
  const r = await createApiKey(venueId, { name: "Light controller", scope: "read", ownership: "venue" }, owner.id);
  if (!r.ok) throw new Error(r.error);
  readKey = r.key;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a booking as the API gives it", () => {
  it("says whether it is only held for payment, and whether it is a test", async () => {
    const held = await book(courtA, 8);
    await getDb().prepare("UPDATE bookings SET hold_until = '2099-01-01 10:15:00' WHERE id = ?").run(held.id);
    const read = async (code: string) => (await (await bookingGet(call(`/api/v1/bookings/${code}`, readKey), params(code))).json()).booking;
    expect(await read(held.code)).toMatchObject({ holdUntil: "2099-01-01T10:15:00.000Z", test: false, status: "confirmed" });
    // Paid, it is firm.
    await setPaymentStatus(held.code, true, "cash");
    expect((await read(held.code)).holdUntil).toBeNull();
    const firm = await book(courtA, 9);
    expect(await read(firm.code)).toMatchObject({ holdUntil: null, test: false });
    await getDb().prepare("UPDATE bookings SET test = true WHERE id = ?").run(firm.id);
    expect((await read(firm.code)).test).toBe(true);
    // `sport` is what was booked: on a court offering several activities, this booking's, not the court's first.
    await getDb().prepare("INSERT INTO court_activities (court_id, sport) VALUES (?, 'pickleball') ON CONFLICT DO NOTHING").run(courtA);
    await getDb().prepare("UPDATE bookings SET sport = 'pickleball' WHERE id = ?").run(firm.id);
    expect(await read(firm.code)).toMatchObject({ sport: "pickleball", courtName: "Court A" });
  });
});

describe("webhooks", () => {
  it("send the booking exactly as the API gives it, the exact moments included; a held booking let go arrives as cancelled", async () => {
    const added = await addEndpoint(venueId, "https://hooks.example.com/lights", { adminId: owner.id, ownership: "venue" });
    if (!added.ok) throw new Error(added.error);
    await sweepWebhookEvents();
    await getDb().prepare("DELETE FROM webhook_deliveries").run();
    const made = await book(courtB, 10);
    await getDb().prepare("UPDATE bookings SET hold_until = datetime('now', '+15 minutes') WHERE id = ?").run(made.id);
    await sweepWebhookEvents();
    const got = receiver();
    await deliverWebhooks();
    const sent = JSON.parse(got[0].body);
    const api = (await (await bookingGet(call(`/api/v1/bookings/${made.code}`, readKey), params(made.code))).json()).booking;
    expect(sent.type).toBe("booking.created");
    expect(sent.data.booking).toEqual(api);
    expect(sent.data.booking).toMatchObject({ startsAt: expect.stringMatching(/Z$/), endsAt: expect.stringMatching(/Z$/), players: 1, participants: [], test: false });
    expect(sent.data.booking.holdUntil).toMatch(/Z$/);
    // Every field a receiver had before is still there, under the same name.
    for (const field of ["code", "status", "paymentStatus", "date", "startMin", "endMin", "startHour", "endHour", "courtId", "courtName", "sport", "name", "phone", "email", "totalPrice", "paidByOthers", "depositPaid", "coachId", "noShow", "createdAt"])
      expect(sent.data.booking).toHaveProperty(field);

    // Not paid in time: let go, and sent as cancelled, no longer held.
    await getDb().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minutes') WHERE id = ?").run(made.id);
    expect(await releaseExpiredHolds()).toBeGreaterThan(0);
    await sweepWebhookEvents();
    await deliverWebhooks();
    const cancelled = JSON.parse(got[1].body);
    expect(cancelled).toMatchObject({ type: "booking.cancelled", data: { booking: { code: made.code, status: "cancelled", holdUntil: null } } });
  });

  it("are signed with the new and the old secret for a day after a rotation, unless the old one is stopped", async () => {
    const added = await addEndpoint(venueId, "https://hooks.example.com/door", { adminId: owner.id, ownership: "venue" });
    if (!added.ok) throw new Error(added.error);
    const ep = added.endpoint.id;
    const rotated = await rotateEndpointSecret(ep, venueId, owner);
    if (!rotated.ok || !rotated.secret) throw new Error("rotate");
    expect(rotated.detail).toContain("until");
    expect((await listEndpoints(venueId)).find((e) => e.id === ep)!.oldSecretUntil).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await getDb().prepare("DELETE FROM webhook_deliveries").run();
    await getDb().prepare("INSERT INTO webhook_deliveries (endpoint_id, event, payload) VALUES (?, 'ping', '{\"n\":1}')").run(ep);
    const got = receiver();
    await deliverWebhooks();
    const first = readSignature(got[0].sig);
    expect(first.v1).toEqual([hmac(rotated.secret, first.t, got[0].body), hmac(added.secret, first.t, got[0].body)]);
    expect(got[0].sig).toMatch(/^t=\d+,v1=[0-9a-f]{64},v1=[0-9a-f]{64}$/);

    // A day later, only the new one.
    await getDb().prepare("INSERT INTO webhook_deliveries (endpoint_id, event, payload) VALUES (?, 'ping', '{\"n\":2}')").run(ep);
    await deliverWebhooks(new Date(Date.now() + 25 * 3_600_000));
    expect(readSignature(got[1].sig).v1).toEqual([hmac(rotated.secret, readSignature(got[1].sig).t, got[1].body)]);

    // Rotated again and the old one stopped now: one signature at once.
    const again = await rotateEndpointSecret(ep, venueId, owner);
    if (!again.ok || !again.secret) throw new Error("rotate");
    expect(await stopOldSecret(ep, venueId, owner)).toMatchObject({ detail: expect.stringContaining("stopped now") });
    expect(await stopOldSecret(ep, venueId, owner)).toBeNull();
    await getDb().prepare("INSERT INTO webhook_deliveries (endpoint_id, event, payload) VALUES (?, 'ping', '{\"n\":3}')").run(ep);
    await deliverWebhooks();
    expect(readSignature(got[2].sig).v1).toEqual([hmac(again.secret, readSignature(got[2].sig).t, got[2].body)]);
    // Asked for at once: no overlap.
    const now = await rotateEndpointSecret(ep, venueId, owner, { stopOldNow: true });
    expect(now).toMatchObject({ ok: true, detail: expect.stringContaining("stopped at once") });
    expect((await listEndpoints(venueId)).find((e) => e.id === ep)!.oldSecretUntil).toBeNull();
  });

  it("give no overlap to the secret of an address whose owner left: it was theirs", async () => {
    const mgr = await createAdmin({ password: "a long enough password", email: `devices${++n}@keys.my`, venueId, role: "manager", name: "Leaving Lee" });
    if (!mgr.ok) throw new Error(mgr.error);
    const own = await addEndpoint(venueId, "https://hooks.example.com/lee", { adminId: mgr.admin.id, ownership: "person" });
    if (!own.ok) throw new Error(own.error);
    await getDb().prepare("UPDATE admins SET role = 'desk' WHERE id = ?").run(mgr.admin.id);
    const rotated = await rotateEndpointSecret(own.endpoint.id, venueId, owner);
    expect(rotated).toMatchObject({ ok: true, detail: expect.stringContaining("stopped at once") });
    expect((await listEndpoints(venueId)).find((e) => e.id === own.endpoint.id)!.oldSecretUntil).toBeNull();
    await getDb().prepare("DELETE FROM webhook_endpoints WHERE id = ?").run(own.endpoint.id);
  });
});

describe("GET /bookings a page at a time", () => {
  it("pages with limit and after, gives next while more remain, and filters by court and status", async () => {
    const from = day;
    const all = (await (await bookingsGet(call(`/api/v1/bookings?from=${from}&to=${from}`, readKey))).json()) as { bookings: { code: string }[]; next: string | null };
    expect(all.next).toBeNull();
    for (const h of [12, 13, 14]) await book(courtA, h);
    await book(courtB, 15);
    const everything = (await (await bookingsGet(call(`/api/v1/bookings?from=${from}&to=${from}`, readKey))).json()).bookings as { code: string }[];
    expect(everything.length).toBeGreaterThanOrEqual(6);
    // Two at a time: every booking once, in the same order, and no next on the last page.
    const seen: string[] = [];
    let after: string | null = null;
    let pages = 0;
    do {
      const url: string = `/api/v1/bookings?from=${from}&to=${from}&limit=2${after ? `&after=${encodeURIComponent(after)}` : ""}`;
      const page = (await (await bookingsGet(call(url, readKey))).json()) as { bookings: { code: string }[]; next: string | null };
      expect(page.bookings.length).toBeLessThanOrEqual(2);
      seen.push(...page.bookings.map((b) => b.code));
      after = page.next;
      pages++;
    } while (after && pages < 20);
    expect(seen).toEqual(everything.map((b) => b.code));
    expect(pages).toBe(Math.ceil(everything.length / 2));

    const onB = (await (await bookingsGet(call(`/api/v1/bookings?from=${from}&to=${from}&courtId=${courtB}`, readKey))).json()).bookings as { courtId: number }[];
    expect(onB.length).toBeGreaterThan(0);
    expect(onB.every((b) => b.courtId === courtB)).toBe(true);
    const cancelled = (await (await bookingsGet(call(`/api/v1/bookings?from=${from}&to=${from}&status=cancelled`, readKey))).json()).bookings as { status: string }[];
    expect(cancelled.length).toBeGreaterThan(0);
    expect(cancelled.every((b) => b.status === "cancelled")).toBe(true);

    const refused = async (query: string) => (await bookingsGet(call(`/api/v1/bookings?from=${from}&to=${from}&${query}`, readKey))).status;
    expect(await refused("limit=0")).toBe(400);
    expect(await refused("limit=1001")).toBe(400);
    expect(await refused("limit=abc")).toBe(400);
    expect(await refused("after=not-a-cursor")).toBe(400);
    expect(await refused("status=held")).toBe(400);
    expect(await refused(`courtId=${otherCourt}`)).toBe(404);
  });

  it("reads a page in the same few queries however many bookings it holds", async () => {
    const db = getDb();
    const spy = vi.spyOn(db, "prepare");
    await bookingsPage(venueId, { from: day, to: day, limit: 1 });
    const small = spy.mock.calls.length;
    spy.mockClear();
    const big = await bookingsPage(venueId, { from: day, to: day, limit: 1000 });
    expect(big.bookings.length).toBeGreaterThanOrEqual(6);
    expect(spy.mock.calls.length).toBe(small);
    expect(small).toBeLessThanOrEqual(4);
  });
});

describe("a rotated key", () => {
  it("keeps the old key working for a day, then stops it; a manager can stop it now; each is on the record", async () => {
    const made = await createApiKey(venueId, { name: "Door controller", scope: "read", ownership: "venue" }, owner.id);
    if (!made.ok) throw new Error(made.error);
    const rotated = await rotateApiKey(made.record.id, venueId, owner);
    if (!rotated.ok) throw new Error(rotated.error);
    expect(await status(made.key)).toBe(200);
    expect(await status(rotated.key)).toBe(200);
    expect(rotated.record).toMatchObject({ id: made.record.id, oldPrefix: made.key.slice(0, 10), prefix: rotated.key.slice(0, 10) });
    expect(rotated.oldUntil).toBe(rotated.record.oldKeyUntil);
    const hours = (Date.parse(`${rotated.oldUntil!.replace(" ", "T")}Z`) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    // The overlap over: the old key stops by itself, the new one carries on.
    await getDb().prepare("UPDATE venue_api_keys SET old_key_until = datetime('now', '-1 minutes') WHERE id = ?").run(made.record.id);
    expect(await status(made.key)).toBe(401);
    expect(await status(rotated.key)).toBe(200);
    expect((await listApiKeys(venueId)).find((k) => k.id === made.record.id)).toMatchObject({ oldKeyUntil: null, oldPrefix: null });
    // Rotated again, then "Stop the old one now".
    const again = await rotateApiKey(made.record.id, venueId, owner);
    if (!again.ok) throw new Error(again.error);
    expect(await status(rotated.key)).toBe(200);
    expect(await stopOldApiKey(made.record.id, venueId, owner)).toMatchObject({ detail: expect.stringContaining("stopped now") });
    expect(await status(rotated.key)).toBe(401);
    expect(await status(again.key)).toBe(200);
    expect(await stopOldApiKey(made.record.id, venueId, owner)).toBeNull();
    // Revoked, the key and any old one with it stop.
    const third = await rotateApiKey(made.record.id, venueId, owner);
    if (!third.ok) throw new Error(third.error);
    await getDb().prepare("UPDATE venue_api_keys SET revoked_at = datetime('now') WHERE id = ?").run(made.record.id);
    expect(await status(again.key)).toBe(401);
    expect(await status(third.key)).toBe(401);
  });

  it("is rotated, stopped now, or rotated with the old one stopped at once through the integrations route, each logged", async () => {
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
    const post = (body: unknown) =>
      integrationsPost(new NextRequest("http://localhost/api/admin/integrations", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }));
    const made = await (await post({ venueId, action: "key", name: "Lights relay", scope: "read", ownership: "venue" })).json();
    const rotated = await post({ venueId, action: "rotate", kind: "key", id: made.record.id });
    const answer = await rotated.json();
    expect(answer.record.oldKeyUntil).toBeTruthy();
    expect(await status(made.key)).toBe(200);
    expect((await post({ venueId, action: "stopOld", kind: "key", id: made.record.id })).status).toBe(200);
    expect(await status(made.key)).toBe(401);
    expect((await post({ venueId, action: "stopOld", kind: "key", id: made.record.id })).status).toBe(404);
    const leaked = await (await post({ venueId, action: "rotate", kind: "key", id: made.record.id, now: true })).json();
    expect(leaked.record.oldKeyUntil).toBeNull();
    expect(await status(answer.key)).toBe(401);
    expect(await status(leaked.key)).toBe(200);
    expect((await post({ venueId, action: "stopOld", kind: "nope", id: 1 })).status).toBe(400);
    const log = (await listActivity([venueId], { limit: 100 })).map((a) => a.detail).join("\n");
    expect(log).toContain("keeps working until");
    expect(log).toContain("stopped now by");
    expect(log).toContain("stopped at once");
    expect(log).not.toMatch(/ms_[rwa]_[A-Za-z0-9_-]{20,}/);
  });
});

describe("GET /venue for devices", () => {
  it("says which courts share a floor, and when the venue is staffed", async () => {
    const hall = await createCourt({ venueId, name: "Futsal hall", sport: "futsal", offPeakRate: 80, peakRate: 120 });
    const net = await createCourt({ venueId, name: "Netball", sport: "netball", offPeakRate: 60, peakRate: 90 });
    if (!hall.ok || !net.ok) throw new Error("court");
    expect(await setCourtParts(hall.court.id, [courtA, courtB])).toMatchObject({ ok: true });
    expect(await setCourtParts(net.court.id, [courtB])).toMatchObject({ ok: true });
    const venue = async () => (await (await venueGet(call("/api/v1/venue", readKey))).json()).venue;
    const v = await venue();
    const court = (id: number) => v.courts.find((c: { id: number }) => c.id === id);
    expect(court(hall.court.id)).toMatchObject({ parts: [courtA, courtB], partOf: [], sharesFloorWith: [courtA, courtB, net.court.id].sort((a, b) => a - b) });
    expect(court(courtA)).toMatchObject({ parts: [], partOf: [hall.court.id], sharesFloorWith: [hall.court.id] });
    expect(court(courtB)).toMatchObject({ partOf: [hall.court.id, net.court.id].sort((a, b) => a - b) });
    expect(court(net.court.id).sharesFloorWith).toEqual([courtB, hall.court.id].sort((a, b) => a - b));
    expect(court(courtA).unmanned).toBe(false);
    // Always staffed until the venue says otherwise; then the window, to the minute.
    expect(v).toMatchObject({ staffedFromMin: null, staffedToMin: null, unstaffedHours: false });
    await getDb().prepare("UPDATE venues SET staffed_from_min = 450, staffed_to_min = 1335 WHERE id = ?").run(venueId);
    expect(await venue()).toMatchObject({ staffedFromMin: 450, staffedToMin: 1335, unstaffedHours: true });
    // Staffed round the clock is no unstaffed time; never staffed, or a window across midnight, is.
    await getDb().prepare("UPDATE venues SET staffed_from_min = 0, staffed_to_min = 1440 WHERE id = ?").run(venueId);
    expect((await venue()).unstaffedHours).toBe(false);
    await getDb().prepare("UPDATE venues SET staffed_from_min = 600, staffed_to_min = 600 WHERE id = ?").run(venueId);
    expect((await venue()).unstaffedHours).toBe(true);
    await getDb().prepare("UPDATE venues SET staffed_from_min = 1320, staffed_to_min = 360 WHERE id = ?").run(venueId);
    expect((await venue()).unstaffedHours).toBe(true);
  });
});
