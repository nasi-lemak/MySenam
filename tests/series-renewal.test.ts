import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { setHoldPolicy } from "../src/lib/holds";
import { setHouseRules } from "../src/lib/house-rules";
import { savePaymentSettings } from "../src/lib/payments";
import { setVenueOverrides } from "../src/lib/policy-overrides";
import { isRenewal, renewalFor, RENEW_NOTICE_DAYS, seriesEnding, tellSeriesEnding } from "../src/lib/series-renewal";
import { cancelBooking, createBooking, createBookingSeries, createCourt, createVenue, updateCourt } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import { shortDate } from "../src/lib/region";
import * as bookingsRoute from "../src/app/api/bookings/route";
import * as renewRoute from "../src/app/api/bookings/renew/route";
import * as endingRoute from "../src/app/api/admin/bookings/series-ending/route";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * A regular's weekly court booking, warned before it ends and renewed in one step (the decisions of 22 November 2026;
 * docs/features/booking.md#renewing-a-weekly-booking): one email per series when its last week is within seven days (not for a
 * cancelled series, nor one with nobody to write to); renewing books the same court, weekday, start and length from the week after,
 * through the booking route (today's prices, the venue's payment rules), weeks taken meanwhile skipped and named; staff see the
 * series ending this week or next and renew one at the counter, on the counter's own rules.
 */

const ZONE = "Asia/Kuala_Lumpur";
const today = todayISO(ZONE);
const day = (k: number) => addDays(today, k);
const at = (h: number) => h * 60;
/** "Now", some days on: the lib's clock is the venue's, read from the moment given. */
const daysOn = (k: number) => new Date(Date.now() + k * 86_400_000);
let n = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;

let venueId: number;
let otherVenueId: number;

async function court(venue = venueId, rate = 20): Promise<number> {
  const made = await createCourt({ venueId: venue, name: `Renew Court ${++n}`, sport: "badminton", offPeakRate: rate, peakRate: rate, capacity: 1 });
  if (!made.ok) throw new Error(made.error);
  return made.court.id;
}

/** A weekly series of `weeks` weeks from `first` days ahead, at 10:00 for an hour. */
async function series(courtId: number, over: { weeks?: number; first?: number; email?: string | null; who?: string; userId?: number; hour?: number } = {}) {
  const who = over.who ?? phone();
  const made = await createBookingSeries({
    courtId,
    date: day(over.first ?? 1),
    weeks: over.weeks ?? 2,
    start: at(over.hour ?? 10),
    end: at((over.hour ?? 10) + 1),
    name: "Aisyah Rahman",
    phone: who,
    ...(over.email === null ? {} : { email: over.email ?? `renew${n}@example.my` }),
    ...(over.userId ? { userId: over.userId } : {}),
  });
  if (!made.ok) throw new Error(made.error);
  return { ...made, who };
}

const warnings = async (seriesCode: string) =>
  (await getDb()
    .prepare("SELECT recipient, locale, subject, body, kind FROM messages WHERE dedupe_key = ? ORDER BY id")
    .all(`series-ending:${seriesCode.toUpperCase()}`)) as { recipient: string; locale: string; subject: string; body: string; kind: string }[];

async function customer(name: string) {
  const ph = phone();
  const made = await registerUser({ name, email: `${name.toLowerCase().replace(/\W/g, "")}${n}@example.my`, phone: ph, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, phone: ph, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function staff(role: "manager" | "desk") {
  const made = await createAdmin({ name: `Staff ${++n}`, email: `staff${n}@renew.test`, password: "a long enough password", venueId, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}

// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  asBooker(
    new NextRequest(url, {
      method,
      headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    body,
    cookie
  );
const post = async (cookie: string | null, body: Record<string, unknown>) => {
  const res = await bookingsRoute.POST(req("http://localhost/api/bookings", "POST", cookie, body));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { code?: string; bookings?: { id: number; code: string; date: string; courtId: number; startMin: number; endMin: number; totalPrice: number; paymentStatus: string; seriesCode: string | null }[]; skipped?: { date: string; reason: string }[] } };
};

beforeAll(async () => {
  const v = await createVenue({ name: "Renew Hall", area: "Ampang", address: "x", phone: "0312977001", openMin: at(7), closeMin: at(23) });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  // Long enough for a renewal's later weeks to be bookable, and for 26 weeks at most.
  expect((await setHouseRules(venueId, { aheadDays: 60, seriesWeeks: 26 })).ok).toBe(true);
  const o = await createVenue({ name: "Other Renew Hall", area: "Ampang", address: "x", phone: "0312977002", openMin: at(7), closeMin: at(23) });
  if (!o.ok) throw new Error("venue");
  otherVenueId = o.venue.id;
});

describe("the warning before a weekly booking ends", () => {
  it("is written once per series, when its last week is within seven days, in the customer's language, with a link that opens it to renew", async () => {
    const made = await series(await court(), { weeks: 2, first: 1 });
    const code = made.seriesCode!;
    await getDb().prepare("UPDATE bookings SET locale = 'ms' WHERE series_code = ?").run(code);
    // Today its last week is eight days away: not yet.
    await tellSeriesEnding(new Date(), true);
    expect(await warnings(code)).toEqual([]);
    // Three days on, five days left: written.
    await tellSeriesEnding(daysOn(3), true);
    const sent = await warnings(code);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ recipient: made.bookings[0].email, locale: "ms", kind: "customer_notice" });
    expect(sent[0].subject).toContain("Tempahan mingguan anda di Renew Hall tamat pada");
    const last = made.bookings[made.bookings.length - 1];
    expect(sent[0].body).toContain(`/my-booking?code=${last.code}&t=`);
    expect(sent[0].body).toContain("renew=1");
    // Again, and a day later: nothing more.
    await tellSeriesEnding(daysOn(3), true);
    await tellSeriesEnding(daysOn(4), true);
    expect(await warnings(code)).toHaveLength(1);
    expect(RENEW_NOTICE_DAYS).toBe(7);
  });

  it("goes to the account's address where the booking has none, and to nobody for a counter series without one", async () => {
    const member = await customer("Siti Member");
    const own = await series(await court(), { weeks: 2, first: 1, email: null, who: member.phone, userId: member.id });
    const counter = await series(await court(), { weeks: 2, first: 1, email: null });
    await tellSeriesEnding(daysOn(3), true);
    expect((await warnings(own.seriesCode!)).map((m) => m.recipient)).toEqual([member.email]);
    expect(await warnings(counter.seriesCode!)).toEqual([]);
    // Staff see the counter's series, as not told.
    const listed = await seriesEnding([venueId], daysOn(3));
    expect(listed.find((s) => s.seriesCode === counter.seriesCode)).toMatchObject({ told: false, phone: counter.who, weeks: 2 });
    expect(listed.find((s) => s.seriesCode === own.seriesCode)).toMatchObject({ told: true });
  });

  it("is not written for a cancelled series, nor one whose last weeks were cancelled", async () => {
    const all = await series(await court(), { weeks: 2, first: 1 });
    for (const b of all.bookings) expect((await cancelBooking(b.code, all.who)).ok).toBe(true);
    const cut = await series(await court(), { weeks: 3, first: 1 });
    expect((await cancelBooking(cut.bookings[2].code, cut.who)).ok).toBe(true);
    await tellSeriesEnding(daysOn(3), true);
    expect(await warnings(all.seriesCode!)).toEqual([]);
    expect(await warnings(cut.seriesCode!)).toEqual([]);
    const listed = (await seriesEnding(null, daysOn(3))).map((s) => s.seriesCode);
    expect(listed).not.toContain(all.seriesCode);
    expect(listed).not.toContain(cut.seriesCode);
    expect(await renewalFor(all.seriesCode!, all.who)).toMatchObject({ ok: false, code: "RENEW_CANCELLED" });
    expect(await renewalFor(cut.seriesCode!, cut.who)).toMatchObject({ ok: false, code: "RENEW_CANCELLED" });
  });

  it("lists for staff only their own venues' series", async () => {
    const elsewhere = await series(await court(otherVenueId), { weeks: 2, first: 1 });
    expect((await seriesEnding([venueId])).map((s) => s.seriesCode)).not.toContain(elsewhere.seriesCode);
    // A venue taking bookings 14 days ahead (the default): its next week, 15 days off, can be renewed from tomorrow.
    expect((await seriesEnding([otherVenueId])).find((s) => s.seriesCode === elsewhere.seriesCode)).toMatchObject({ renewFrom: day(1) });
    expect(await renewalFor(elsewhere.seriesCode!, elsewhere.who)).toMatchObject({ ok: false, code: "RENEW_NOT_YET", vars: { date: day(1) } });
    expect(isRenewal(await renewalFor(elsewhere.seriesCode!, elsewhere.who, daysOn(1)))).toBe(true);
    expect(await seriesEnding([])).toEqual([]);
  });
});

describe("renewing a weekly booking", () => {
  it("offers the same court, weekday, start and length from the week after its last, for its original length", async () => {
    const courtId = await court();
    const made = await series(courtId, { weeks: 2, first: 1 });
    const plan = await renewalFor(made.bookings[0].code, made.who);
    if (!isRenewal(plan)) throw new Error(plan.error);
    expect(plan).toMatchObject({ seriesCode: made.seriesCode, courtId, startMin: at(10), endMin: at(11), lastDate: day(8), from: day(15), weeks: 2, maxWeeks: 26 });
    expect(dayOfWeek(plan.from)).toBe(dayOfWeek(made.bookings[0].date));
    // Not for another number, nor a weekly booking ending months away.
    expect(await renewalFor(made.seriesCode!, "0100000000")).toMatchObject({ ok: false, code: "RENEW_NOT_FOUND" });
    const far = await series(await court(), { weeks: 8, first: 1 });
    expect(await renewalFor(far.seriesCode!, far.who)).toMatchObject({ ok: false, code: "RENEW_NOT_YET" });
    // The plan the page shows: each week's price at today's rates.
    const res = await renewRoute.GET(withPhone(req(`http://localhost/api/bookings/renew?code=${made.bookings[1].code}`, "GET", null), made.who));
    expect(res.status).toBe(200);
    const shown = (await res.json()) as { renewal: { weeks: number; from: string }; prices: (number | null)[] };
    expect(shown.renewal).toMatchObject({ weeks: 2, from: day(15) });
    expect(shown.prices).toHaveLength(26);
    expect(shown.prices.slice(0, 2)).toEqual([20, 20]);
  });

  it("books the next weeks through the booking route at today's prices, skips a week taken meanwhile and names it, and is not warned about again", async () => {
    const regular = await customer("Farah Regular");
    const courtId = await court();
    const made = await series(courtId, { weeks: 2, first: 1, who: regular.phone, userId: regular.id });
    const code = made.seriesCode!;
    // Somebody else takes the second week the renewal would book; the venue puts its price up.
    const other = await createBooking({ courtId, date: day(22), start: at(10), end: at(11), name: "Someone Else", phone: phone() });
    if (!other.ok) throw new Error(other.error);
    expect((await updateCourt(courtId, { offPeakRate: 30, peakRate: 30 })).ok).toBe(true);

    const res = await post(regular.cookie, { renews: code, phone: regular.phone, weeks: 3 });
    expect(res.status).toBe(201);
    const bookings = res.body.bookings!;
    expect(bookings.map((b) => b.date)).toEqual([day(15), day(29)]);
    expect(res.body.skipped).toEqual([{ date: day(22), reason: "already booked" }]);
    for (const b of bookings) expect(b).toMatchObject({ courtId, startMin: at(10), endMin: at(11), totalPrice: 30, paymentStatus: "unpaid" });
    // A new weekly booking of its own, kept as the renewal of the old; the old weeks keep their price.
    expect(bookings[0].seriesCode).not.toBe(code);
    const kept = (await getDb().prepare("SELECT DISTINCT renews_series FROM bookings WHERE id IN (?, ?)").all(bookings[0].id, bookings[1].id)) as { renews_series: string }[];
    expect(kept).toEqual([{ renews_series: code.toUpperCase() }]);
    expect(made.bookings.every((b) => b.totalPrice === 20)).toBe(true);

    // Renewed: neither offered again, listed for staff, nor warned about.
    expect(await renewalFor(code, regular.phone)).toMatchObject({ ok: false, code: "RENEW_DONE" });
    expect((await seriesEnding([venueId])).map((s) => s.seriesCode)).not.toContain(code);
    await tellSeriesEnding(daysOn(12), true);
    expect(await warnings(code)).toEqual([]);
    expect((await post(regular.cookie, { renews: code, phone: regular.phone })).body.code).toBe("RENEW_DONE");
  });

  it("is refused signed out, as any weekly booking is, and cannot be pointed at another court or time", async () => {
    const courtId = await court();
    const made = await series(courtId, { weeks: 2, first: 2 });
    const res = await post(null, { renews: made.seriesCode, phone: made.who, weeks: 2 });
    expect(res.body.code).toBe("SERIES_NEEDS_ACCOUNT");
    // One week needs no account; the court and time given are the series', whatever the request says.
    const one = await post(null, { renews: made.seriesCode, phone: made.who, weeks: 1, courtId: await court(), start: at(15), end: at(16) });
    expect(one.status).toBe(201);
    expect(one.body.bookings![0]).toMatchObject({ courtId, date: day(16), startMin: at(10), endMin: at(11) });
    expect((await post(null, { renews: "SR-NOPE", phone: made.who })).status).toBe(404);
  });

  it("holds the weeks for payment at a venue that holds bookings until paid online, as a new weekly booking", async () => {
    const v = await createVenue({ name: "Hold Hall", area: "Ampang", address: "x", phone: "0312977003", openMin: at(7), closeMin: at(23) });
    if (!v.ok) throw new Error("venue");
    expect((await setHouseRules(v.venue.id, { aheadDays: 60 })).ok).toBe(true);
    const saved = await savePaymentSettings(v.venue.id, { apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "S-key", sandbox: true, enabled: true });
    if (!saved.ok) throw new Error(saved.error);
    const regular = await customer("Hold Regular");
    const made = await series(await court(v.venue.id), { weeks: 2, first: 1, who: regular.phone, userId: regular.id });
    expect((await setHoldPolicy(v.venue.id, { on: true, minutes: 10 })).ok).toBe(true);
    const res = await post(regular.cookie, { renews: made.seriesCode, phone: regular.phone });
    expect(res.status).toBe(201);
    expect(res.body.bookings).toHaveLength(2);
    expect(res.body.holdUntil).not.toBeNull();
  });
});

describe("renewing at the counter", () => {
  it("lists the series ending this week or next, and renews one on the counter's rules: a manager's assisted booking, paid there", async () => {
    const courtId = await court();
    const made = await series(courtId, { weeks: 2, first: 3, email: null });
    const desk = await staff("desk");
    const manager = await staff("manager");
    const listed = await endingRoute.GET(req("http://localhost/api/admin/bookings/series-ending", "GET", desk.cookie));
    expect(((await listed.json()) as { series: { seriesCode: string }[] }).series.map((s) => s.seriesCode)).toContain(made.seriesCode);

    // A walk-in's series (no account behind it): the desk is refused, as for any weekly booking it makes without the customer's account.
    const byDesk = await post(desk.cookie, { renews: made.seriesCode, phone: made.who, weeks: 2 });
    expect(byDesk.body.code).toBe("R9_DESK_SERIES");
    // A manager, where the venue lets its managers book it as assisted, with a reason; paid in cash as it is booked.
    expect((await setVenueOverrides(venueId, ["assisted"], manager.id)).ok).toBe(true);
    const done = await post(manager.cookie, {
      renews: made.seriesCode,
      phone: made.who,
      weeks: 2,
      paidAtCounter: "cash",
      overridePolicies: ["assisted"],
      overrideReason: "Regular renewing at the desk",
    });
    expect(done.status).toBe(201);
    expect(done.body.bookings!.map((b) => [b.date, b.paymentStatus])).toEqual([
      [day(17), "paid"],
      [day(24), "paid"],
    ]);
    const made_on = (await getDb().prepare("SELECT DISTINCT made_on FROM bookings WHERE id = ?").all(done.body.bookings![0].id)) as { made_on: string }[];
    expect(made_on).toEqual([{ made_on: "staff" }]);
    const after = await endingRoute.GET(req("http://localhost/api/admin/bookings/series-ending", "GET", desk.cookie));
    expect(((await after.json()) as { series: { seriesCode: string }[] }).series.map((s) => s.seriesCode)).not.toContain(made.seriesCode);
    // Who did it, in the activity log; a walk-in's series is not written to.
    const logged = (await getDb().prepare("SELECT admin_id FROM staff_actions WHERE action = 'booking.series_renewed' AND booking_code = ?").all(done.body.bookings![0].code)) as { admin_id: number }[];
    expect(logged).toEqual([{ admin_id: manager.id }]);
    expect(await getDb().prepare("SELECT 1 FROM messages WHERE dedupe_key = ?").get(`series-renewed:${done.body.bookings![0].code}`)).toBeUndefined();
  });

  it("lets the desk renew a series its customer booked with their own account, as that account's, and tells the customer (22 November 2026)", async () => {
    const regular = await customer("Desk Regular");
    const courtId = await court();
    const made = await series(courtId, { weeks: 2, first: 2, email: null, who: regular.phone, userId: regular.id });
    await getDb().prepare("UPDATE bookings SET locale = 'ms' WHERE series_code = ?").run(made.seriesCode);
    // A week the renewal would book is taken by somebody else.
    const other = await createBooking({ courtId, date: day(23), start: at(10), end: at(11), name: "Someone Else", phone: phone() });
    if (!other.ok) throw new Error(other.error);
    const desk = await staff("desk");
    // No manager, no reason: the account's own weekly booking.
    const res = await post(desk.cookie, { renews: made.seriesCode, phone: regular.phone, weeks: 3, paidAtCounter: "card" });
    expect(res.body.error ?? null).toBeNull();
    expect(res.status).toBe(201);
    const bookings = res.body.bookings!;
    expect(bookings.map((b) => [b.date, b.paymentStatus])).toEqual([
      [day(16), "paid"],
      [day(30), "paid"],
    ]);
    const owners = (await getDb().prepare("SELECT DISTINCT user_id, made_on FROM bookings WHERE id IN (?, ?)").all(bookings[0].id, bookings[1].id)) as { user_id: number; made_on: string }[];
    expect(owners).toEqual([{ user_id: regular.id, made_on: "staff" }]);
    // The customer is told, in their language, the weeks booked and the one skipped, at the account's address.
    const told = (await getDb().prepare("SELECT recipient, locale, subject, body FROM messages WHERE dedupe_key = ?").all(`series-renewed:${bookings[0].code}`)) as { recipient: string; locale: string; subject: string; body: string }[];
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ recipient: regular.email, locale: "ms" });
    expect(told[0].subject).toBe("Tempahan mingguan anda di Renew Hall telah diperbaharui");
    expect(told[0].body).toContain(`2 minggu ditempah, pada ${shortDate(day(16), "ms")}, ${shortDate(day(30), "ms")}`);
    expect(told[0].body).toContain(`sudah diambil orang lain: ${shortDate(day(23), "ms")}`);
    expect(told[0].body).toContain(`/my-booking?code=${bookings[0].code}&t=`);
    // Which member of staff, in the activity log.
    const logged = (await getDb().prepare("SELECT admin_id, detail FROM staff_actions WHERE action = 'booking.series_renewed' AND booking_code = ?").all(bookings[0].code)) as { admin_id: number; detail: string }[];
    expect(logged).toHaveLength(1);
    expect(logged[0].admin_id).toBe(desk.id);
    expect(logged[0].detail).toContain("as the customer's own account's");
  });
});
