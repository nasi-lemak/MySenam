import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { registerUser, createSession, SESSION_COOKIE } from "../src/lib/auth";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { discardBooking } from "../src/lib/coaching";
import {
  cancelCounterPromo,
  consumeCounterPromo,
  COUNTER_PROMO_MINUTES,
  counterPromoStatus,
  counterPromoUse,
  firstNameAndInitial,
  issueCounterPromo,
  lookUpCounterPromo,
  offersCounterPromo,
  readCounterCode,
} from "../src/lib/counter-promo";
import { getDb } from "../src/lib/db";
import { phoneNumber } from "../src/lib/phone-check";
import { pruneOldData } from "../src/lib/privacy";
import { resetRateLimits } from "../src/lib/rate-limit";
import { COUNTER_OFFER_QR_PREFIX, readScannedCode } from "../src/lib/scan-code";
import { applyPromo, createBooking, createCourt, createPromoCode, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as bookingsRoute from "../src/app/api/bookings/route";
import * as quoteRoute from "../src/app/api/quote/route";
import * as deskRoute from "../src/app/api/admin/counter-promo/route";
import * as customerRoute from "../src/app/api/me/counter-promo/route";

/**
 * A first-time code at the counter on the customer's counter code (ADR 0110; docs/features/pricing.md#first-time-codes):
 * six digits that only find a permission kept on the server, bound to the venue, the account, the promo code and the
 * account's verified number; looked up by staff of that venue only, with a lockout on wrong codes; quoting changes
 * nothing; the booking uses it up once, in the promo claim's transaction; a booking that does not stand gives it back.
 */

await ensureBootstrapAdmin();
const OWNER_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const day = (n: number) => addDays(todayISO(), n);
const MIN = 60_000;

let hall: number;
let other: number;
let courtId: number;
let deskCookie: string;
let deskId: number;
let desk2Cookie: string;
let desk2Id: number;
let strangerCookie: string;
let ip = 0;
let n = 0;

function req(url: string, method: string, cookie: string | null, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++ip % 250}.${ip % 200}`, ...(cookie ? { cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
type Answer = { status: number; body: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(handler: (r: NextRequest) => Promise<Response>, r: NextRequest): Promise<Answer> {
  const res = await handler(r);
  return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function staff(name: string, venueId: number, role: "manager" | "desk") {
  const made = await createAdmin({ name, email: `${name.toLowerCase().replace(/\W/g, "")}@counter-code.test`, password: "a long enough password", venueId, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}

async function customer(phone: string, verified = true) {
  const made = await registerUser({ name: "Aisyah Kamal", email: `aisyah${++n}@counter-code.test`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (verified) await getDb().prepare("UPDATE users SET verified_phone = ?, phone_verified_at = datetime('now') WHERE id = ?").run(phoneNumber(phone), made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function promo(venueId: number, code: string, over: Partial<Parameters<typeof createPromoCode>[0]> = {}) {
  const r = await createPromoCode({ venueId, code, description: "Your first game", kind: "amount", value: 5, validFrom: todayISO(), validTo: day(90), firstTime: true, adminId: OWNER_ID, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.promo;
}

async function issued(userId: number, venueId: number, code: string, now = Date.now()) {
  const r = await issueCounterPromo(userId, venueId, code, now);
  if (!r.ok) throw new Error(r.error);
  return r;
}

async function looked(adminId: number, venueId: number, digits: string, now = Date.now()) {
  const r = await lookUpCounterPromo(adminId, venueId, digits, now);
  if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
  return r;
}

const permission = async (id: number) =>
  (await getDb().prepare("SELECT ended_reason, booking_id FROM counter_promo_permissions WHERE id = ?").get(id)) as { ended_reason: string | null; booking_id: number | null };

/** The desk's booking of one hour at the counter, as the booking form sends it with a counter code. */
const deskBooking = (cookie: string, hour: number, date: string, phone: string, extra: Record<string, unknown>) =>
  call(bookingsRoute.POST, req("/api/bookings", "POST", cookie, { courtId, date, start: hour * 60, end: (hour + 1) * 60, name: "Aisyah Kamal", phone, ...extra }));

beforeAll(async () => {
  const a = await createVenue({ name: "Code Hall", area: "Cheras", address: "1 Jalan Kod", phone: "0312340301", openMin: 7 * 60, closeMin: 23 * 60 });
  const b = await createVenue({ name: "Other Code Hall", area: "Cheras", address: "2 Jalan Kod", phone: "0312340302", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!a.ok || !b.ok) throw new Error("venue");
  hall = a.venue.id;
  other = b.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = datetime('now'), book_ahead_days = 60 WHERE id IN (?, ?)").run(hall, other);
  const c = await createCourt({ venueId: hall, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  await promo(hall, "HELLO5");
  await promo(hall, "EVERYONE5", { firstTime: false });
  await promo(other, "HELLO5");
  ({ id: deskId, cookie: deskCookie } = await staff("Dina Desk", hall, "desk"));
  ({ id: desk2Id, cookie: desk2Cookie } = await staff("Mo Manager", hall, "manager"));
  ({ cookie: strangerCookie } = await staff("Sam Elsewhere", other, "manager"));
});

beforeEach(async () => {
  await resetRateLimits();
});

describe("issuing a counter code", () => {
  it("needs the account's verified number and a first-time code good here; gives six digits kept only as a keyed hash", async () => {
    const unverified = await customer("0171120001", false);
    expect(await issueCounterPromo(unverified.id, hall, "HELLO5")).toMatchObject({ ok: false, code: "PROMO_COUNTER_VERIFY" });
    const me = await customer("0171120002");
    expect(await issueCounterPromo(me.id, hall, "EVERYONE5")).toMatchObject({ ok: false, code: "PROMO_COUNTER_OFFER" });
    expect(await issueCounterPromo(me.id, hall, "NOSUCH")).toMatchObject({ ok: false, code: "PROMO_COUNTER_OFFER" });
    const now = Date.now();
    const got = await issued(me.id, hall, "hello5", now);
    expect(got.code).toMatch(/^\d{6}$/);
    expect(got).toMatchObject({ promoCode: "HELLO5", expiresAt: now + COUNTER_PROMO_MINUTES * MIN });
    const row = (await getDb().prepare("SELECT * FROM counter_promo_permissions WHERE user_id = ?").get(me.id)) as Record<string, unknown>;
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    // The digits are in no column.
    expect(Object.values(row).some((v) => String(v).includes(got.code))).toBe(false);
    expect(new Date(row.expires_at as string).getTime()).toBe(now + 10 * MIN);
  });

  it("is refused for an account that has had its first booking here", async () => {
    const me = await customer("0171120003");
    const made = await createBooking({ courtId, date: day(20), hours: [9], name: me.name, phone: me.phone, userId: me.id });
    if (!made.ok) throw new Error(made.error);
    expect(await issueCounterPromo(me.id, hall, "HELLO5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
  });

  it("a new code stops the last one working, and cancelling stops it; one open code per account and venue", async () => {
    const me = await customer("0171120004");
    const first = await issued(me.id, hall, "HELLO5");
    const second = await issued(me.id, hall, "HELLO5");
    const open = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM counter_promo_permissions WHERE user_id = ? AND ended_at IS NULL").get(me.id)) as { n: number };
    expect(open.n).toBe(1);
    if (first.code !== second.code) expect(await lookUpCounterPromo(deskId, hall, first.code)).toMatchObject({ ok: false, code: "PROMO_COUNTER_EXPIRED" });
    const found = await looked(deskId, hall, second.code);
    expect(found).toMatchObject({ customer: `Aisyah K.`, promo: { code: "HELLO5", kind: "amount", value: 5 } });
    expect(await counterPromoStatus(me.id, hall)).toMatchObject({ state: "active", promoCode: "HELLO5" });
    expect(await cancelCounterPromo(me.id, hall)).toBe(true);
    expect(await lookUpCounterPromo(deskId, hall, second.code)).toMatchObject({ ok: false, code: "PROMO_COUNTER_EXPIRED" });
    expect(await counterPromoStatus(me.id, hall)).toEqual({ state: "none" });
    // And what the desk had looked up is no use either.
    expect(await counterPromoUse({ permissionId: found.permissionId, adminId: deskId, venueId: hall, promoCode: "HELLO5", phone: me.phone })).toMatchObject({ ok: false, code: "PROMO_COUNTER_EXPIRED" });
  });

  it("expires after ten minutes, for the lookup and for the booking", async () => {
    const me = await customer("0171120005");
    const now = Date.now();
    const got = await issued(me.id, hall, "HELLO5", now);
    const found = await looked(deskId, hall, got.code, now + 9 * MIN);
    expect(found.secondsLeft).toBe(60);
    expect(await lookUpCounterPromo(deskId, hall, got.code, now + 10 * MIN)).toMatchObject({ ok: false, code: "PROMO_COUNTER_EXPIRED" });
    expect(await counterPromoUse({ permissionId: found.permissionId, adminId: deskId, venueId: hall, promoCode: "HELLO5", phone: me.phone, now: now + 10 * MIN })).toMatchObject({ ok: false, code: "PROMO_COUNTER_EXPIRED" });
    expect(await consumeCounterPromo(found.permissionId, 1, now + 10 * MIN)).toBe(false);
    expect(await counterPromoStatus(me.id, hall, now + 10 * MIN)).toEqual({ state: "none" });
  });

  it("is bound to its venue, its code and the account's current number", async () => {
    const me = await customer("0171120006");
    const got = await issued(me.id, hall, "HELLO5");
    // Another venue with a code of the same name: the digits find nothing there.
    expect(await lookUpCounterPromo(deskId, other, got.code)).toMatchObject({ ok: false, code: "PROMO_COUNTER_INVALID" });
    const found = await looked(deskId, hall, got.code);
    const use = (over: Partial<Parameters<typeof counterPromoUse>[0]>) => counterPromoUse({ permissionId: found.permissionId, adminId: deskId, venueId: hall, promoCode: "HELLO5", phone: me.phone, ...over });
    expect(await use({})).toMatchObject({ ok: true, userId: me.id });
    expect(await use({ phone: "+60 17 112 0006" })).toMatchObject({ ok: true });
    expect(await use({ venueId: other })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    expect(await use({ promoCode: "EVERYONE5" })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    expect(await use({ phone: "0171120099" })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PHONE" });
    // Only the member of staff who looked it up may use it: its id alone, from anybody else, is nothing.
    expect(await use({ adminId: desk2Id })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    expect(await use({ permissionId: "x" })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    // The account's number changed since: as good as no code.
    await getDb().prepare("UPDATE users SET phone = ? WHERE id = ?").run("0171120098", me.id);
    expect(await use({})).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    expect(await lookUpCounterPromo(deskId, hall, got.code)).toMatchObject({ ok: false, code: "PROMO_COUNTER_INVALID" });
  });

  it("is offered on a venue's page only where a first-time code is good there now", async () => {
    const plain = await createVenue({ name: "Plain Code Hall", area: "Cheras", address: "3 Jalan Kod", phone: "0312340303" });
    if (!plain.ok) throw new Error(plain.error);
    expect(await offersCounterPromo(plain.venue.id)).toBe(false);
    await promo(plain.venue.id, "ANYONE5", { firstTime: false });
    expect(await offersCounterPromo(plain.venue.id)).toBe(false);
    await promo(plain.venue.id, "FIRST5");
    expect(await offersCounterPromo(plain.venue.id)).toBe(true);
    expect(await offersCounterPromo(plain.venue.id, day(91))).toBe(false);
  });

  it("reads six digits typed or as its QR code carries them, which the check-in scanner says is no booking", () => {
    expect(readCounterCode("123456")).toBe("123456");
    expect(readCounterCode(" 123 456 ")).toBe("123456");
    expect(readCounterCode("123-456")).toBe("123456");
    expect(readCounterCode(`${COUNTER_OFFER_QR_PREFIX}004211`)).toBe("004211");
    expect(readCounterCode("12345")).toBeNull();
    expect(readCounterCode("MS-123456")).toBeNull();
    expect(readCounterCode(123456)).toBeNull();
    expect(readScannedCode(`${COUNTER_OFFER_QR_PREFIX}004211`)).toEqual({ kind: "counterPromo" });
    expect(firstNameAndInitial("Aisyah binti Kamal")).toBe("Aisyah K.");
    expect(firstNameAndInitial("Mei")).toBe("Mei");
  });
});

describe("the customer's route", () => {
  it("gives the code and a QR code of it to the signed-in customer, says where it stands, and cancels it", async () => {
    const me = await customer("0171120010");
    expect((await call(customerRoute.POST, req("/api/me/counter-promo", "POST", null, { venueId: hall, code: "HELLO5" }))).status).toBe(401);
    const got = await call(customerRoute.POST, req("/api/me/counter-promo", "POST", me.cookie, { venueId: hall, code: "HELLO5" }));
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ promoCode: "HELLO5", seconds: 600, minutes: 10 });
    expect(got.body.code).toMatch(/^\d{6}$/);
    expect(got.body.qr).toContain("<svg");
    // No token: nothing in the answer but the digits works anywhere, and they only with staff of this venue signed in.
    expect(Object.keys(got.body).sort()).toEqual(["code", "minutes", "promoCode", "qr", "seconds"]);
    const status = await call(customerRoute.GET, req(`/api/me/counter-promo?venueId=${hall}`, "GET", me.cookie));
    expect(status.body).toMatchObject({ state: "active", promoCode: "HELLO5" });
    expect(JSON.stringify(status.body)).not.toContain(got.body.code);
    const gone = await call(customerRoute.DELETE, req(`/api/me/counter-promo?venueId=${hall}`, "DELETE", me.cookie));
    expect(gone.body).toEqual({ cancelled: true });
    expect((await call(customerRoute.GET, req(`/api/me/counter-promo?venueId=${hall}`, "GET", me.cookie))).body).toEqual({ state: "none" });
    const unverified = await customer("0171120011", false);
    const refused = await call(customerRoute.POST, req("/api/me/counter-promo", "POST", unverified.cookie, { venueId: hall, code: "HELLO5" }));
    expect(refused).toMatchObject({ status: 403, body: { code: "PROMO_COUNTER_VERIFY" } });
  });
});

describe("looking a code up at the desk", () => {
  it("is for staff who may act at the venue; it shows the first name and initial and the offer, and is logged without the digits", async () => {
    const me = await customer("0171120020");
    const got = await issued(me.id, hall, "HELLO5");
    const ask = (cookie: string | null, venueId = hall, code: unknown = got.code) => call(deskRoute.POST, req("/api/admin/counter-promo", "POST", cookie, { venueId, code }));
    expect((await ask(null)).status).toBe(401);
    expect((await ask(me.cookie)).status).toBe(401);
    expect((await ask(strangerCookie)).status).toBe(403);
    const ok = await ask(deskCookie, hall, `${COUNTER_OFFER_QR_PREFIX}${got.code}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, customer: "Aisyah K.", promo: { code: "HELLO5", kind: "amount", value: 5 } });
    // Nothing more of the customer than that.
    expect(JSON.stringify(ok.body)).not.toContain(me.phone);
    expect(JSON.stringify(ok.body)).not.toContain(me.email);
    expect(JSON.stringify(ok.body)).not.toContain("Kamal");
    const log = (await getDb().prepare("SELECT action, detail FROM staff_actions WHERE action = 'promo.counter_lookup' ORDER BY id DESC LIMIT 1").get()) as { action: string; detail: string };
    expect(log.detail).toContain("HELLO5");
    expect(log.detail).not.toContain(got.code);
    // A wrong one is not logged as found.
    expect((await ask(deskCookie, hall, "000000")).status).toBe(404);
  });

  it("answers every wrong code alike and locks the account out after five, then the venue's staff after twenty", async () => {
    const me = await customer("0171120021");
    const got = await issued(me.id, hall, "HELLO5");
    const wrong = (d: number) => String((Number(got.code) + d) % 1_000_000).padStart(6, "0");
    const ask = (cookie: string, code: string) => call(deskRoute.POST, req("/api/admin/counter-promo", "POST", cookie, { venueId: hall, code }));
    const answers: Answer[] = [];
    for (let i = 1; i <= 5; i++) answers.push(await ask(deskCookie, wrong(i)));
    answers.push(await ask(deskCookie, "12"));
    expect(answers.slice(0, 5).every((a) => a.status === 404)).toBe(true);
    expect(new Set(answers.slice(0, 5).map((a) => JSON.stringify(a.body))).size).toBe(1);
    expect(answers[0].body.code).toBe("PROMO_COUNTER_INVALID");
    // Locked out now, even for the right code.
    const locked = await ask(deskCookie, got.code);
    expect(locked).toMatchObject({ status: 429, body: { code: "PROMO_COUNTER_LOCKED" } });
    // Another member of staff is not, until the venue's staff together reach twenty.
    expect((await ask(desk2Cookie, got.code)).status).toBe(200);
    const more = await Promise.all(Array.from({ length: 4 }, (_, i) => staff(`Extra Desk ${i}`, hall, "desk")));
    for (const s of more) for (let i = 10; i < 14; i++) await ask(s.cookie, wrong(i + more.indexOf(s) * 10));
    // 6 wrong from the first desk, 16 from the others: the venue is locked for everybody.
    expect(await ask(desk2Cookie, got.code)).toMatchObject({ status: 429, body: { code: "PROMO_COUNTER_LOCKED" } });
    // Withdrawing is never locked: the customer can still cancel.
    expect((await call(customerRoute.DELETE, req(`/api/me/counter-promo?venueId=${hall}`, "DELETE", me.cookie))).body).toEqual({ cancelled: true });
  });

  it("holds wrong codes sent all at once to the same five an account and twenty a venue (S63)", async () => {
    const me = await customer("0171120022");
    const got = await issued(me.id, hall, "HELLO5");
    const wrong = (d: number) => String((Number(got.code) + d) % 1_000_000).padStart(6, "0");
    const ask = (cookie: string, code: string) => call(deskRoute.POST, req("/api/admin/counter-promo", "POST", cookie, { venueId: hall, code }));
    // Thirty guesses from one account at the same moment: five are looked up, the rest refused unread.
    const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => ask(deskCookie, wrong(i + 1))));
    expect(burst.filter((a) => a.status === 404)).toHaveLength(5);
    expect(burst.filter((a) => a.status === 429).every((a) => a.body.code === "PROMO_COUNTER_LOCKED")).toBe(true);
    expect(burst.filter((a) => a.status === 429)).toHaveLength(25);
    // A code found is not counted as wrong: another desk looks up the right one, then a few wrong, and is not locked early.
    expect((await ask(desk2Cookie, got.code)).status).toBe(200);
    for (let i = 40; i < 44; i++) expect((await ask(desk2Cookie, wrong(i))).status).toBe(404);
    expect((await ask(desk2Cookie, got.code)).status).toBe(200);
    // The venue's staff together, all at once: twenty wrong in all (five already), then locked.
    const more = await Promise.all(Array.from({ length: 6 }, (_, i) => staff(`Burst Desk ${i}`, hall, "desk")));
    const venueBurst = await Promise.all(more.flatMap((s, k) => Array.from({ length: 5 }, (_, i) => ask(s.cookie, wrong(100 + k * 10 + i)))));
    expect(venueBurst.filter((a) => a.status === 404)).toHaveLength(20 - 5 - 4);
    expect(await ask(desk2Cookie, got.code)).toMatchObject({ status: 429, body: { code: "PROMO_COUNTER_LOCKED" } });
  });
});

describe("quoting and booking with it", () => {
  it("prices the code without using the permission up; the booking uses it once, makes the booking nobody's account and logs it", async () => {
    const me = await customer("0171120030");
    const got = await issued(me.id, hall, "HELLO5");
    const found = await looked(deskId, hall, got.code);
    const date = day(14);
    const quote = await call(
      quoteRoute.GET,
      req(`/api/quote?courtId=${courtId}&sport=badminton&date=${date}&start=600&end=660&promoCode=HELLO5`, "GET", deskCookie, undefined, {
        "x-counter-promo-permission": String(found.permissionId),
        "x-counter-promo-phone": me.phone,
      })
    );
    expect(quote.status).toBe(200);
    expect(quote.body.promo).toMatchObject({ ok: true, code: "HELLO5", firstTime: true, discount: 5 });
    // Quoted twice: still open, still unused.
    await call(quoteRoute.GET, req(`/api/quote?courtId=${courtId}&sport=badminton&date=${date}&start=600&end=660&promoCode=HELLO5`, "GET", deskCookie, undefined, { "x-counter-promo-permission": String(found.permissionId), "x-counter-promo-phone": me.phone }));
    expect(await permission(found.permissionId)).toEqual({ ended_reason: null, booking_id: null });
    // Another desk sending the same id is told it is not theirs.
    const theirs = await call(quoteRoute.GET, req(`/api/quote?courtId=${courtId}&sport=badminton&date=${date}&start=600&end=660&promoCode=HELLO5`, "GET", desk2Cookie, undefined, { "x-counter-promo-permission": String(found.permissionId), "x-counter-promo-phone": me.phone }));
    expect(theirs.body.promo).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });

    const booked = await deskBooking(deskCookie, 10, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1500 });
    expect(booked.status).toBe(201);
    expect(booked.body.booking.totalPrice).toBe(15);
    const id = booked.body.booking.id as number;
    expect(await permission(found.permissionId)).toEqual({ ended_reason: null, booking_id: id });
    expect(await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(id)).toEqual({ user_id: null });
    expect(await getDb().prepare("SELECT first_key FROM promo_uses WHERE booking_id = ?").get(id)).toEqual({ first_key: `v${hall}:u${me.id}` });
    const log = (await getDb().prepare("SELECT detail, booking_code FROM staff_actions WHERE action = 'promo.counter_redeemed' ORDER BY id DESC LIMIT 1").get()) as { detail: string; booking_code: string };
    expect(log.booking_code).toBe(booked.body.booking.code);
    expect(log.detail).not.toContain(got.code);
    expect(await counterPromoStatus(me.id, hall)).toEqual({ state: "used" });

    // A replay: the same permission, another booking, is refused before anything is booked.
    const again = await deskBooking(deskCookie, 11, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1500 });
    expect(again).toMatchObject({ status: 409, body: { code: "PROMO_COUNTER_USED" } });
    expect(await lookUpCounterPromo(deskId, hall, got.code)).toMatchObject({ ok: false, code: "PROMO_COUNTER_USED" });
  });

  it("of two desks booking the customer's game with the same code at once, one gets it", async () => {
    const me = await customer("0171120031");
    const got = await issued(me.id, hall, "HELLO5");
    const one = await looked(deskId, hall, got.code);
    const two = await looked(desk2Id, hall, got.code);
    expect(one.permissionId).toBe(two.permissionId);
    const date = day(15);
    const answers = await Promise.all([
      deskBooking(deskCookie, 12, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: one.permissionId, expectedTotal: 1500 }),
      deskBooking(desk2Cookie, 12, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: two.permissionId, expectedTotal: 1500 }),
    ]);
    const won = answers.filter((a) => a.status === 201);
    expect(won).toHaveLength(1);
    expect(won[0].body.booking.totalPrice).toBe(15);
    expect(answers.find((a) => a.status !== 201)!.status).toBe(409);
    expect((await permission(one.permissionId)).booking_id).toBe(won[0].body.booking.id);
    const uses = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM promo_uses WHERE first_key = ?").get(`v${hall}:u${me.id}`)) as { n: number };
    expect(uses.n).toBe(1);
  });

  it("two bookings at different times at once never both take it (each is the other's earlier booking), and nothing refused is kept", async () => {
    const me = await customer("0171120036");
    const got = await issued(me.id, hall, "HELLO5");
    const one = await looked(deskId, hall, got.code);
    const two = await looked(desk2Id, hall, got.code);
    const date = day(19);
    const answers = await Promise.all([
      deskBooking(deskCookie, 12, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: one.permissionId, expectedTotal: 1500 }),
      deskBooking(desk2Cookie, 13, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: two.permissionId, expectedTotal: 1500 }),
    ]);
    expect(answers.filter((a) => a.status === 201).length).toBeLessThanOrEqual(1);
    for (const a of answers.filter((x) => x.status !== 201)) expect(["PROMO_COUNTER_USED", "DISCOUNT_NOT_APPLIED"]).toContain(a.body.code);
    const uses = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM promo_uses WHERE first_key = ?").get(`v${hall}:u${me.id}`)) as { n: number };
    expect(uses.n).toBe(answers.filter((a) => a.status === 201).length);
    const kept = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ? AND date = ? AND status <> 'cancelled'").get(courtId, date)) as { n: number };
    expect(kept.n).toBe(answers.filter((a) => a.status === 201).length);
  });

  it("is used up by one conditional update: of two at once, one; a quote never uses it", async () => {
    const me = await customer("0171120032");
    const got = await issued(me.id, hall, "HELLO5");
    const found = await looked(deskId, hall, got.code);
    const a = await createBooking({ courtId, date: day(16), hours: [10], name: me.name, phone: me.phone, by: "staff" });
    const b = await createBooking({ courtId, date: day(16), hours: [11], name: me.name, phone: me.phone, by: "staff" });
    if (!a.ok || !b.ok) throw new Error("booking");
    const results = await Promise.all([consumeCounterPromo(found.permissionId, a.booking.id), consumeCounterPromo(found.permissionId, b.booking.id)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    // Used: the claim refuses it on either booking.
    expect(await applyPromo(b.booking.id, "HELLO5", { permissionId: found.permissionId, adminId: deskId })).toMatchObject({ ok: false, code: "PROMO_COUNTER_USED" });
    // An online booking (the customer's own) takes no counter permission.
    const her = await customer("0171120037");
    const fresh = await issued(her.id, hall, "HELLO5");
    const again = await looked(deskId, hall, fresh.code);
    const online = await createBooking({ courtId, date: day(16), hours: [12], name: her.name, phone: her.phone, userId: her.id });
    if (!online.ok) throw new Error(online.error);
    expect(await applyPromo(online.booking.id, "HELLO5", { permissionId: again.permissionId, adminId: deskId })).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    expect(await permission(again.permissionId)).toEqual({ ended_reason: null, booking_id: null });
  });

  it("a booking that does not stand gives the permission back, usable until it expires", async () => {
    const me = await customer("0171120033");
    const got = await issued(me.id, hall, "HELLO5");
    const found = await looked(deskId, hall, got.code);
    const date = day(17);
    // A total other than the one shown: refused with the price now, nothing kept.
    const refused = await deskBooking(deskCookie, 10, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1000 });
    expect(refused).toMatchObject({ status: 409, body: { code: "PRICE_CHANGED" } });
    expect(await permission(found.permissionId)).toEqual({ ended_reason: null, booking_id: null });
    // Claimed on a booking that is then discarded: open again.
    const made = await createBooking({ courtId, date, hours: [12], name: me.name, phone: me.phone, by: "staff" });
    if (!made.ok) throw new Error(made.error);
    expect(await applyPromo(made.booking.id, "HELLO5", { permissionId: found.permissionId, adminId: deskId })).toMatchObject({ ok: true });
    expect((await permission(found.permissionId)).booking_id).toBe(made.booking.id);
    await discardBooking(made.booking.id);
    expect(await permission(found.permissionId)).toEqual({ ended_reason: null, booking_id: null });
    // And the booking that stands takes it, once.
    const booked = await deskBooking(deskCookie, 14, date, me.phone, { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1500 });
    expect(booked.status).toBe(201);
    expect((await permission(found.permissionId)).booking_id).toBe(booked.body.booking.id);
  });

  it("takes no code on a booking it is not for: another number", async () => {
    const me = await customer("0171120034");
    const got = await issued(me.id, hall, "HELLO5");
    const found = await looked(deskId, hall, got.code);
    const wrong = await deskBooking(deskCookie, 15, day(18), "0171120035", { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1500 });
    expect(wrong).toMatchObject({ status: 409, body: { code: "PROMO_COUNTER_PHONE" } });
    const weekly = await deskBooking(deskCookie, 15, day(18), me.phone, { promoCode: "HELLO5", counterPromoPermission: found.permissionId, expectedTotal: 1500, weeks: 2 });
    expect(weekly).toMatchObject({ status: 403, body: { code: "PROMO_COUNTER_PROOF" } });
    expect(await permission(found.permissionId)).toEqual({ ended_reason: null, booking_id: null });
  });
});

describe("retention", () => {
  it("deletes counter codes after a day, used or not, with their lookups", async () => {
    const me = await customer("0171120040");
    const got = await issued(me.id, hall, "HELLO5");
    const found = await looked(deskId, hall, got.code);
    await getDb().prepare("UPDATE counter_promo_permissions SET created_at = now() - interval '3 days' WHERE id = ?").run(found.permissionId);
    await pruneOldData();
    expect(await getDb().prepare("SELECT 1 FROM counter_promo_permissions WHERE id = ?").get(found.permissionId)).toBeUndefined();
    expect(await getDb().prepare("SELECT 1 FROM counter_promo_lookups WHERE permission_id = ?").get(found.permissionId)).toBeUndefined();
  });
});
