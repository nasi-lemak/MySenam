import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { checkBookingLink, LINK_MIN_DAYS } from "../src/lib/booking-access";
import { BOOKING_LINK_HEADER, BOOKING_PHONE_HEADER } from "../src/lib/booking-phone";
import { LINKS_AGAIN_PER_DAY, sendLinkAgain } from "../src/lib/booking-recovery";
import { getDb } from "../src/lib/db";
import { familySessions } from "../src/lib/family-bookings";
import { setHouseRules } from "../src/lib/house-rules";
import { addManaged, editManaged } from "../src/lib/managed-people";
import { myBookingStart } from "../src/lib/my-booking-view";
import { acceptInvite, createAtVenue, createInvite, revokeGuardianship } from "../src/lib/participants";
import { phoneNumber } from "../src/lib/phone-check";
import { resetRateLimits } from "../src/lib/rate-limit";
import { accountHasBooking, createBooking, createBookingSeries, createCourt, createVenue, listUserBookings, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as access } from "../src/app/api/access/route";
import { POST as deskLink } from "../src/app/api/admin/bookings/link/route";
import { POST as claim } from "../src/app/api/bookings/claim/route";
import { POST as cancel } from "../src/app/api/bookings/cancel/route";
import { POST as recover } from "../src/app/api/bookings/recover/route";
import { GET as reschedule } from "../src/app/api/bookings/reschedule/route";
import * as bookingsRoute from "../src/app/api/bookings/route";

/**
 * Getting back into a booking without weakening S38 (the owner's decisions D14 and D19 of 15 December 2026; ADR 0109;
 * docs/features/booking.md#who-may-do-what-with-a-booking): the link by email again, to the booking's own address only, the
 * same answer for every code and phone and held to its allowances; the counter giving it again after checking, on the
 * record; an account claiming a booking by the number it has checked, never a child's; and a guardian reaching a child's
 * counter booking through the relationship it was booked through, and nobody else through a number.
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
const at = (h: number) => h * 60;
let n = 0;
let slot = 0;
const phone = () => `0178${String(++n).padStart(6, "0")}`;
let venue: number;
let court: number;
let otherCourt: number;
type Staff = { id: number; name: string; cookie: string };
let desk: Staff;
let manager: Staff;
let otherManager: Staff;

const req = (url: string, method: string, cookie: string | null, body?: unknown, headers: Record<string, string> = {}, ip?: string) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": ip ?? `10.88.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const byPhone = (p: string) => ({ [BOOKING_PHONE_HEADER]: encodeURIComponent(p) });

async function adult(name: string, opts: { phone?: string; checked?: boolean } = {}) {
  const ph = opts.phone ?? phone();
  const made = await registerUser({ name: `${name} ${++n}`, email: `rc${n}@recovery.test`, phone: ph, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (opts.checked) await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = ? WHERE id = ?").run(phoneNumber(ph), made.user.id);
  return { ...made.user, phone: ph, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
type Adult = Awaited<ReturnType<typeof adult>>;

async function staff(venueId: number, name: string, role: "manager" | "desk"): Promise<Staff> {
  const made = await createAdmin({ name, email: `${name.toLowerCase().replace(/\W/g, "")}${++n}@recovery.test`, password: "a long enough password", venueId, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, name, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}

/** A guest booking (no account), as the counter or a guest online makes one. */
async function guest(ph: string, email?: string) {
  const made = await createBooking({ courtId: court, date: day(3 + Math.floor(slot / 12)), hours: [8 + (slot++ % 12)], name: "Nurul", phone: ph, ...(email ? { email } : {}) });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

/** The next free hour of the court, for a booking through the route. */
const nextHour = () => {
  const k = slot++;
  return { date: day(20 + Math.floor(k / 12)), start: at(8 + (k % 12)), end: at(9 + (k % 12)) };
};

/** A child of this account, known to the venue by a booking the account made for them online. */
async function childKnownHere(parent: Adult, displayName: string) {
  const made = await addManaged(parent.id, { displayName, relationship: "parent", authority: true }, parent.name);
  if (!made.ok) throw new Error(`${made.code}: ${made.error}`);
  const res = await bookingsRoute.POST(req("/api/bookings", "POST", parent.cookie, { courtId: court, ...nextHour(), name: parent.name, phone: parent.phone, participantIds: [made.person.id] }));
  if (res.status !== 201) throw new Error(`online booking: ${res.status} ${JSON.stringify(await res.json())}`);
  return { id: made.person.id, name: made.person.displayName };
}

/** The counter booking a child on a number, with no email: what B190 found. */
async function atCounter(by: Staff, who: { name: string; phone: string }, participantIds: number[]) {
  const res = await bookingsRoute.POST(req("/api/bookings", "POST", by.cookie, { courtId: court, ...nextHour(), name: who.name, phone: who.phone, participantIds }));
  const body = (await res.json()) as { booking: { id: number; code: string; date: string; phone: string }; error?: string };
  if (res.status !== 201) throw new Error(`counter booking: ${res.status} ${JSON.stringify(body)}`);
  return body.booking;
}

async function coGuardian(of: Adult, childId: number, who: Adult) {
  const invite = (await createInvite(of, childId, "guardian")) as { code: string };
  const accepted = await acceptInvite(who, { code: invite.code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
}

const linkOf = (url: string) => {
  const u = new URL(url);
  return { code: u.searchParams.get("code")!, t: u.searchParams.get("t")! };
};

/** What each customer route lets this caller do with the booking, by account (cookie), number or link (ADR 0109's table). */
async function rights(b: { code: string; date: string; phone: string }, caller: { cookie?: string | null; link?: string }) {
  const cookie = caller.cookie ?? null;
  const proof: Record<string, string> = caller.link ? { [BOOKING_LINK_HEADER]: caller.link } : {};
  const viewed = await bookingsRoute.GET(req(`/api/bookings?code=${b.code}`, "GET", cookie, undefined, { ...byPhone(b.phone), ...proof }));
  const view = (await viewed.json()) as { booking?: { code: string }; recoveryRequired?: boolean };
  const door = await access(req("/api/access", "POST", cookie, { code: b.code, phone: b.phone, ...(caller.link ? { token: caller.link } : {}) }));
  const change = await reschedule(req(`/api/bookings/reschedule?code=${b.code}&date=${b.date}`, "GET", cookie, undefined, { ...byPhone(b.phone), ...proof }));
  const cancelling = await cancel(req("/api/bookings/cancel", "POST", cookie, { code: b.code, phone: b.phone, preview: true, ...(caller.link ? { token: caller.link } : {}) }));
  return {
    view: viewed.status === 200 && view.booking?.code === b.code && view.recoveryRequired !== true,
    // A court with no door answers 409 "not unmanned" past the gate; 403 is the gate itself (BOOKING_MANAGEMENT_REQUIRED).
    door: door.status !== 403,
    change: change.status !== 403,
    cancel: cancelling.status !== 403,
  };
}
const ALL = { view: true, door: true, change: true, cancel: true };
const NONE = { view: false, door: false, change: false, cancel: false };

beforeAll(async () => {
  const v = await createVenue({ name: "Recovery Hall", area: "PJ", address: "1 Jalan Pulih", phone: "0312340475", openMin: at(7), closeMin: at(23) });
  const w = await createVenue({ name: "Elsewhere Hall", area: "KL", address: "2 Jalan Lain", phone: "0312340476", openMin: at(7), closeMin: at(23) });
  if (!v.ok || !w.ok) throw new Error("venue");
  venue = v.venue.id;
  const c = await createCourt({ venueId: venue, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  const o = await createCourt({ venueId: w.venue.id, name: "Other 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok || !o.ok) throw new Error("court");
  court = c.court.id;
  otherCourt = o.court.id;
  expect((await setHouseRules(venue, { aheadDays: 60 })).ok).toBe(true);
  desk = await staff(venue, "Dina Desk", "desk");
  manager = await staff(venue, "Mona Manager", "manager");
  otherManager = await staff(w.venue.id, "Oskar Other", "manager");
  expect(otherCourt).toBeGreaterThan(0);
});
beforeEach(() => resetRateLimits());
afterEach(() => vi.useRealTimers());

// ---------------------------------------------------------------------------------------------- by email again

describe("the link by email again (D14)", () => {
  it("answers the same for every code and phone, and sends the booking's own link to the address on it only", async () => {
    const email = `on-booking${++n}@recovery.test`;
    const ph = phone();
    const withEmail = await guest(ph, email);
    const without = await guest(phone());
    const answers: string[] = [];
    for (const [code, number] of [
      [withEmail.code, phone()], // the wrong number
      ["MS-NOSUCH", ph], // no such code
      [without.code, without.phone], // a booking with no email
      [withEmail.code, ph], // the right ones
    ]) {
      const res = await recover(req("/api/bookings/recover", "POST", null, { code, phone: number, email: "typed-in@recovery.test" }));
      answers.push(`${res.status} ${JSON.stringify(await res.json())} ${res.headers.get("Cache-Control")}`);
    }
    expect(new Set(answers)).toEqual(new Set(['200 {"ok":true} private, no-store']));
    const sent = (await getDb().prepare("SELECT recipient, booking_id FROM messages WHERE dedupe_key LIKE 'booking-recovery:%'").all()) as { recipient: string; booking_id: number }[];
    expect(sent).toEqual([{ recipient: email, booking_id: withEmail.id }]);
    expect(JSON.stringify(sent)).not.toContain("typed-in");
  });

  it("is the booking's own link, which lasts as the booking's link does, not half an hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 365 * 86_400_000)); // a bucket of its own
    const email = `own-link${++n}@recovery.test`;
    const b = await guest(phone(), email);
    await sendLinkAgain(b.code, b.phone, "en");
    const row = (await getDb().prepare("SELECT params, kind FROM messages WHERE booking_id = ? AND dedupe_key LIKE 'booking-recovery:%'").get(b.id)) as { params: string; kind: string };
    expect(row.kind).toBe("account_email");
    const { code, t } = linkOf(JSON.parse(row.params).link as string);
    expect(code).toBe(b.code);
    const now = Date.now();
    expect(checkBookingLink(b.code, t, now + 60 * 60_000)).toBe("ok");
    expect(checkBookingLink(b.code, t, now + (LINK_MIN_DAYS - 1) * 86_400_000)).toBe("ok");
    // It opens the booking whole, as the confirmation's did.
    const start = await myBookingStart({ user: null, code: b.code, token: t });
    expect(start).toMatchObject({ via: "link" });
    expect(start.found?.booking.code).toBe(b.code);
  });

  it("sends one booking at most one email in 15 minutes and three a day; past that the answer is the same and nothing goes", async () => {
    const email = `capped${++n}@recovery.test`;
    const b = await guest(phone(), email);
    vi.useFakeTimers({ toFake: ["Date"] });
    let clock = Date.now() + 2 * 365 * 86_400_000;
    for (let i = 0; i < 6; i++) {
      vi.setSystemTime(new Date(clock));
      // Twice within the same quarter hour, each from an address of its own.
      for (let k = 0; k < 2; k++) {
        const res = await recover(req("/api/bookings/recover", "POST", null, { code: b.code, phone: b.phone }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
      }
      clock += 16 * 60_000;
    }
    const sent = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE booking_id = ? AND dedupe_key LIKE 'booking-recovery:%'").get(b.id)) as { n: number };
    expect(Number(sent.n)).toBe(LINKS_AGAIN_PER_DAY);
  });

  it("counts each address asking, whatever it asks about, so a guess and a real code are held alike", async () => {
    const b = await guest(phone(), `ip${++n}@recovery.test`);
    const ip = "203.0.113.47";
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const code = i % 2 === 0 ? b.code : `MS-GUESS${i}`;
      statuses.push((await recover(req("/api/bookings/recover", "POST", null, { code, phone: b.phone }, {}, ip))).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429]);
    // Another address is not held by this one.
    expect((await recover(req("/api/bookings/recover", "POST", null, { code: b.code, phone: b.phone }, {}, "203.0.113.48"))).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------- at the counter

describe("the counter gives the link again, on the record (D14)", () => {
  it("shows it as a QR code to scan, or emails it to the address on the booking, with who, how and why logged", async () => {
    const email = `desk${++n}@recovery.test`;
    const b = await guest(phone(), email);
    const shown = await deskLink(req("/api/admin/bookings/link", "POST", desk.cookie, { code: b.code, how: "show", reason: "Regular, known to staff" }));
    expect(shown.status).toBe(200);
    expect(shown.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await shown.json()) as { how: string; url: string; qr: string };
    expect(body.how).toBe("show");
    expect(body.qr.startsWith("<svg")).toBe(true);
    const { code, t } = linkOf(body.url);
    expect(code).toBe(b.code);
    expect(checkBookingLink(b.code, t)).toBe("ok");
    expect(await rights(b, { link: t })).toEqual(ALL);

    const mailed = await deskLink(req("/api/admin/bookings/link", "POST", desk.cookie, { code: b.code, how: "email", reason: "Showed me the booking message", email: "elsewhere@recovery.test" }));
    expect(mailed.status).toBe(200);
    expect(await mailed.json()).toEqual({ ok: true, how: "email" });
    const sent = (await getDb().prepare("SELECT recipient FROM messages WHERE booking_id = ? AND dedupe_key LIKE 'booking-link-desk:%'").all(b.id)) as { recipient: string }[];
    expect(sent).toEqual([{ recipient: email }]);

    const log = (await listActivity([venue], { bookingCode: b.code })).filter((e) => e.action === "booking.link_reissued");
    expect(log.map((e) => [e.adminName, e.actingRole, e.detail])).toEqual(
      expect.arrayContaining([
        ["Dina Desk", "desk", "Shown at the counter as a QR code. Checked: Regular, known to staff"],
        ["Dina Desk", "desk", "Emailed to the address on the booking. Checked: Showed me the booking message"],
      ])
    );
    expect(log).toHaveLength(2);
  });

  it("refuses without a reason, with an identity number, by email with none on the booking, at another venue and for a customer; logging none", async () => {
    const b = await guest(phone());
    const ask = (cookie: string | null, body: Record<string, unknown>) => deskLink(req("/api/admin/bookings/link", "POST", cookie, { code: b.code, ...body }));
    const none = await ask(desk.cookie, { how: "show", reason: "ok" });
    expect(none.status).toBe(400);
    expect(((await none.json()) as { code: string }).code).toBe("LINK_REASON_NEEDED");
    const id = await ask(desk.cookie, { how: "show", reason: "Saw IC 900101-14-5678" });
    expect(id.status).toBe(400);
    expect(((await id.json()) as { code: string }).code).toBe("LINK_REASON_ID");
    const noEmail = await ask(desk.cookie, { how: "email", reason: "Known to staff" });
    expect(noEmail.status).toBe(409);
    expect(((await noEmail.json()) as { code: string }).code).toBe("LINK_NO_EMAIL");
    expect((await ask(otherManager.cookie, { how: "show", reason: "Known to staff" })).status).toBe(404);
    const customer = await adult("Curious");
    expect((await ask(customer.cookie, { how: "show", reason: "Known to staff" })).status).toBe(401);
    expect((await ask(null, { how: "show", reason: "Known to staff" })).status).toBe(401);
    expect((await listActivity([venue], { bookingCode: b.code })).filter((e) => e.action === "booking.link_reissued")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------- by a checked number

describe("an account claims a guest booking by the number it has checked (D14)", () => {
  it("puts it on the account, which then opens it whole, its series' other weeks with it", async () => {
    const me = await adult("Checked", { checked: true });
    const b = await guest(me.phone);
    expect(await rights(b, { cookie: me.cookie })).toEqual(NONE);
    const res = await claim(req("/api/bookings/claim", "POST", me.cookie, { code: b.code.toLowerCase() }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, code: b.code });
    expect(await accountHasBooking(me.id, b.id)).toBe(true);
    expect((await listUserBookings(me.id)).map((r) => r.code)).toContain(b.code);
    expect(await rights(b, { cookie: me.cookie })).toEqual(ALL);
    const row = (await getDb().prepare("SELECT user_id, claimed_by_user_id, claimed_at FROM bookings WHERE id = ?").get(b.id)) as Record<string, unknown>;
    // The booking keeps no account of its own: the venue's records are as they were.
    expect(row).toMatchObject({ user_id: null, claimed_by_user_id: me.id });
    expect(row.claimed_at).not.toBeNull();

    const weekly = await createBookingSeries({ courtId: court, date: day(30), hours: [21], weeks: 3, name: "Nurul", phone: me.phone });
    if (!weekly.ok) throw new Error(weekly.error);
    expect((await claim(req("/api/bookings/claim", "POST", me.cookie, { code: weekly.bookings[1].code }))).status).toBe(200);
    for (const w of weekly.bookings) expect(await accountHasBooking(me.id, w.id)).toBe(true);
  });

  it("refuses an unchecked number, and gives one answer for every booking it cannot have", async () => {
    const unchecked = await adult("Unchecked");
    const theirs = await guest(unchecked.phone);
    const no = await claim(req("/api/bookings/claim", "POST", unchecked.cookie, { code: theirs.code }));
    expect(no.status).toBe(409);
    expect(((await no.json()) as { code: string }).code).toBe("BOOKING_CLAIM_UNCHECKED");
    expect(await accountHasBooking(unchecked.id, theirs.id)).toBe(false);
    expect((await claim(req("/api/bookings/claim", "POST", null, { code: theirs.code }))).status).toBe(401);

    const me = await adult("Checker", { checked: true });
    const otherNumber = await guest(phone());
    const anAccounts = await adult("Owner", { phone: me.phone });
    const madeWithAccount = await createBooking({ courtId: court, date: day(5), hours: [22], name: anAccounts.name, phone: me.phone, userId: anAccounts.id });
    if (!madeWithAccount.ok) throw new Error(madeWithAccount.error);
    // Under the address another account has proved: that account's already.
    const proved = await adult("Proved");
    await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(proved.id);
    const underTheirAddress = await guest(me.phone, proved.email);
    const answers = new Set<string>();
    for (const code of [otherNumber.code, madeWithAccount.booking.code, underTheirAddress.code, "MS-NOSUCH"]) {
      const res = await claim(req("/api/bookings/claim", "POST", me.cookie, { code }));
      answers.add(`${res.status} ${JSON.stringify(await res.json())}`);
    }
    expect([...answers]).toHaveLength(1);
    expect([...answers][0]).toMatch(/^404 .*BOOKING_CLAIM_REFUSED/);
    expect(await accountHasBooking(me.id, otherNumber.id)).toBe(false);
    expect(await accountHasBooking(me.id, underTheirAddress.id)).toBe(false);

    // A number changed since it was checked is not checked.
    const changed = await adult("Changed", { checked: true });
    const onOld = await guest(changed.phone);
    await getDb().prepare("UPDATE users SET phone = ? WHERE id = ?").run(phone(), changed.id);
    expect((await claim(req("/api/bookings/claim", "POST", changed.cookie, { code: onOld.code }))).status).toBe(409);
  });

  it("never claims a booking naming a child, even on the account's own checked number", async () => {
    const parent = await adult("Parent", { checked: true });
    const kid = await childKnownHere(parent, "Siti");
    // A second adult who now holds and has checked the number the child's booking was made on.
    const counter = await atCounter(desk, parent, [kid.id]);
    const holder = await adult("Holder", { checked: true, phone: parent.phone });
    const res = await claim(req("/api/bookings/claim", "POST", holder.cookie, { code: counter.code }));
    expect(res.status).toBe(404);
    expect(await accountHasBooking(holder.id, counter.id)).toBe(false);
    expect(await rights(counter, { cookie: holder.cookie })).toEqual(NONE);
  });
});

// ---------------------------------------------------------------------------------------------- guardians (D19, B190)

describe("a guardian and a child's counter booking (D19, B190)", () => {
  it("is on the account of the guardian it was booked through, as if they had booked it: listed, opened, door, change and cancel", async () => {
    // No checked number: the install has no SMS or WhatsApp (B190's case).
    const parent = await adult("Bilal's parent");
    const bilal = await childKnownHere(parent, "Bilal");
    const b = await atCounter(manager, parent, [bilal.id]);
    const via = (await getDb()
      .prepare("SELECT bp.via_guardian_id, g.user_id FROM booking_participants bp JOIN participant_guardians g ON g.id = bp.via_guardian_id WHERE bp.booking_id = ?")
      .get(b.id)) as { via_guardian_id: number; user_id: number };
    expect(via.user_id).toBe(parent.id);
    expect(((await getDb().prepare("SELECT user_id, email FROM bookings WHERE id = ?").get(b.id)) as Record<string, unknown>)).toEqual({ user_id: null, email: null });

    expect(await accountHasBooking(parent.id, b.id)).toBe(true);
    expect((await listUserBookings(parent.id)).map((r) => r.code)).toContain(b.code);
    const start = await myBookingStart({ user: { id: parent.id } as never, code: b.code });
    expect(start.via).toBe("account");
    expect(start.found?.booking.code).toBe(b.code);
    // Opened from the account by its code alone, no number typed.
    const alone = await bookingsRoute.GET(req(`/api/bookings?code=${b.code}`, "GET", parent.cookie));
    expect(((await alone.json()) as { booking?: { code: string } }).booking?.code).toBe(b.code);
    expect(await rights(b, { cookie: parent.cookie })).toEqual(ALL);
    // Their family's sessions say they booked it.
    expect((await familySessions(parent.id)).find((s) => s.bookingId === b.id)?.bookedByYou).toBe(true);

    // Cancelled by the guardian, paid at the counter: owed back at the counter, the way it was paid, never to the guardian's credit.
    expect((await setPaymentStatus(b.code, true, "cash", "desk")).ok).toBe(true);
    const done = await cancel(req("/api/bookings/cancel", "POST", parent.cookie, { code: b.code, phone: b.phone }));
    expect(done.status).toBe(200);
    const owed = (await getDb().prepare("SELECT amount::float AS amount, via FROM counter_refunds_owed WHERE booking_id = ?").all(b.id)) as { amount: number; via: string }[];
    expect(owed).toEqual([{ amount: 20, via: "cash" }]);
  });

  it("gives nothing of it to the child's other guardian, a stranger on the same number, or the code and phone alone", async () => {
    const mum = await adult("Mum");
    const dad = await adult("Dad");
    const kid = await childKnownHere(mum, "Aisha");
    await coGuardian(mum, kid.id, dad);
    const b = await atCounter(desk, mum, [kid.id]);
    // The other guardian sees the session, as before, and none of the booking.
    expect((await familySessions(dad.id)).some((s) => s.bookingId === b.id && !s.bookedByYou)).toBe(true);
    expect(await accountHasBooking(dad.id, b.id)).toBe(false);
    expect(await rights(b, { cookie: dad.cookie })).toEqual(NONE);
    // An adult whose account carries the same number, with no relationship to her.
    const sameNumber = await adult("Same number", { phone: mum.phone });
    expect(await accountHasBooking(sameNumber.id, b.id)).toBe(false);
    expect(await rights(b, { cookie: sameNumber.cookie })).toEqual(NONE);
    // Signed out, the code and phone only find it.
    expect(await rights(b, {})).toEqual(NONE);
    // Her mother's account has it.
    expect(await rights(b, { cookie: mum.cookie })).toEqual(ALL);
  });

  it("is lost with the relationship: revoked, paused for a review or archived, and back when the pause ends", async () => {
    const parent = await adult("Revoked parent");
    const kid = await childKnownHere(parent, "Omar");
    const b = await atCounter(desk, parent, [kid.id]);
    expect(await accountHasBooking(parent.id, b.id)).toBe(true);
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid.id, parent.id)) as { id: number };

    await getDb().prepare("UPDATE participant_guardians SET suspended_at = now() WHERE id = ?").run(g.id);
    expect(await accountHasBooking(parent.id, b.id)).toBe(false);
    expect(await rights(b, { cookie: parent.cookie })).toEqual(NONE);
    await getDb().prepare("UPDATE participant_guardians SET suspended_at = NULL WHERE id = ?").run(g.id);
    expect(await accountHasBooking(parent.id, b.id)).toBe(true);

    expect(await editManaged(parent.id, kid.id, { archived: true }, parent.name)).toMatchObject({ ok: true });
    expect(await accountHasBooking(parent.id, b.id)).toBe(false);
    expect(await editManaged(parent.id, kid.id, { archived: false }, parent.name)).toMatchObject({ ok: true });
    expect(await accountHasBooking(parent.id, b.id)).toBe(true);

    expect(await revokeGuardianship(g.id, { venueId: venue, participantId: kid.id, admin: { id: manager.id, name: manager.name } }, "Court order shown at the desk")).toMatchObject({ ok: true });
    expect(await accountHasBooking(parent.id, b.id)).toBe(false);
    expect((await listUserBookings(parent.id)).map((r) => r.code)).not.toContain(b.code);
    expect(await rights(b, { cookie: parent.cookie })).toEqual(NONE);
  });

  it("is nobody's through a relationship where another family's child is on it, the number is two guardians', or it was booked before", async () => {
    const parent = await adult("Shared booking parent");
    const own = await childKnownHere(parent, "Danish");
    // Another family's child whose guardian, recorded at the venue, gave the same number.
    const other = await createAtVenue({
      venueId: venue,
      admin: { id: manager.id, name: manager.name },
      displayName: "Elena",
      guardian: { name: "Encik Faiz", phone: parent.phone, relationship: "parent", authority: true },
    });
    if (!other.ok) throw new Error(other.error);
    const mixed = await atCounter(desk, parent, [own.id, other.participant.id]);
    expect(await accountHasBooking(parent.id, mixed.id)).toBe(false);
    expect(await rights(mixed, { cookie: parent.cookie })).toEqual(NONE);

    // Two live guardians of the same child on the one number: neither is chosen.
    const twinParent = await adult("Twin parent");
    const twin = await childKnownHere(twinParent, "Farah");
    await getDb()
      .prepare("INSERT INTO participant_guardians (participant_id, contact_name, contact_phone, relationship, authority_declared_at, provenance, recorded_by_name, venue_id) VALUES (?, 'Uncle', ?, 'other', now(), 'counter', 'Mona Manager', ?)")
      .run(twin.id, twinParent.phone, venue);
    const ambiguous = await atCounter(desk, twinParent, [twin.id]);
    expect(((await getDb().prepare("SELECT via_guardian_id FROM booking_participants WHERE booking_id = ?").get(ambiguous.id)) as { via_guardian_id: number | null }).via_guardian_id).toBeNull();
    expect(await accountHasBooking(twinParent.id, ambiguous.id)).toBe(false);

    // A child's place recorded before migration 0475: no relationship kept, so nothing is put on an account from its number.
    const oldParent = await adult("Earlier parent");
    const earlier = await childKnownHere(oldParent, "Ilyas");
    const before = await atCounter(desk, oldParent, [earlier.id]);
    await getDb().prepare("UPDATE booking_participants SET via_guardian_id = NULL WHERE booking_id = ?").run(before.id);
    expect(await accountHasBooking(oldParent.id, before.id)).toBe(false);
    // Each guardian still sees theirs as a family's session.
    expect((await familySessions(parent.id)).map((s) => s.bookingId)).toContain(mixed.id);
    expect((await familySessions(twinParent.id)).map((s) => s.bookingId)).toContain(ambiguous.id);
    expect((await familySessions(oldParent.id)).map((s) => s.bookingId)).toContain(before.id);
  });

  it("an account booking for its own child online is its own, as ever; another guardian's online booking is not this one's", async () => {
    const mum = await adult("Online mum");
    const dad = await adult("Online dad");
    const kid = await childKnownHere(mum, "Hana");
    await coGuardian(mum, kid.id, dad);
    const res = await bookingsRoute.POST(req("/api/bookings", "POST", dad.cookie, { courtId: court, ...nextHour(), name: dad.name, phone: dad.phone, participantIds: [kid.id] }));
    expect(res.status).toBe(201);
    const b = ((await res.json()) as { booking: { id: number; code: string; date: string; phone: string } }).booking;
    expect(await accountHasBooking(dad.id, b.id)).toBe(true);
    expect(await accountHasBooking(mum.id, b.id)).toBe(false);
    expect(await rights(b, { cookie: mum.cookie })).toEqual(NONE);
  });
});
