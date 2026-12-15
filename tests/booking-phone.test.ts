import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
// As in a server process: the request-error hook runs only there.
process.env.NEXT_RUNTIME = "nodejs";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { onRequestError } from "../src/instrumentation";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { saveAccount, addBooker, listAccounts } from "../src/lib/accounts";
import { GET as staffLookup } from "../src/app/api/admin/customer-lookup/route";
import { GET as staffParticipants } from "../src/app/api/admin/participants/route";
import { GET as staffNotes } from "../src/app/api/admin/customer-notes/route";
import { GET as staffExport } from "../src/app/api/admin/data-request/route";
import { DELETE as staffRemoveBooker } from "../src/app/api/admin/accounts/bookers/route";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { BOOKING_LINK_HEADER, BOOKING_PHONE_HEADER, bookingJsonHeaders, bookingPhone, holdBookingLink, withBookingManagement, withBookingPhone } from "../src/lib/booking-phone";
import { getDb } from "../src/lib/db";
import { listErrors } from "../src/lib/error-log";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as lookup } from "../src/app/api/bookings/route";
import { POST as cancel } from "../src/app/api/bookings/cancel/route";
import { POST as recover } from "../src/app/api/bookings/recover/route";
import { bookingLinkToken, checkBookingLink } from "../src/lib/booking-access";
import { GET as extras } from "../src/app/api/bookings/extras/route";
import { GET as makeups } from "../src/app/api/bookings/makeups/route";
import { GET as withdraw } from "../src/app/api/bookings/withdraw/route";
import { GET as again } from "../src/app/api/bookings/again/route";
import { GET as renew } from "../src/app/api/bookings/renew/route";
import { GET as absence } from "../src/app/api/bookings/absence/route";
import { GET as movePlace } from "../src/app/api/bookings/move-place/route";
import { GET as reschedule } from "../src/app/api/bookings/reschedule/route";
import { POST as door } from "../src/app/api/access/route";

/**
 * A booking's phone never in a request's address (B152, decided 11 December 2026;
 * docs/architecture/security.md#a-bookings-phone-never-in-an-address): every customer read by code and phone takes the phone
 * in `X-Booking-Phone` and never reads it from the address, with the same proof, link, account, rate limit and private
 * answer as before; the header is never logged; and no page asks for a booking with the phone in the address.
 */

let courtId: number;
let staffVenue: number;
let staffCookie: string;
let n = 0;
let ip = 0;
// Each booking its own hour: twelve a day, from three days ahead, well inside the booking window.
let slot = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;
const from = () => `198.18.${++ip % 250}.${ip % 200}`;

/** A GET from its own address, with whatever headers are given. */
const get = (url: string, headers: Record<string, string> = {}, address = from()) =>
  new NextRequest(`http://localhost${url}`, { headers: { "x-forwarded-for": address, ...headers } });
const header = (p: string) => ({ [BOOKING_PHONE_HEADER]: encodeURIComponent(p) });

async function booked(opts: { userId?: number; email?: string } = {}) {
  const who = phone();
  const made = await createBooking({ courtId, date: addDays(todayISO(), 3 + Math.floor(slot / 12)), hours: [8 + (slot++ % 12)], name: "Nurul", phone: who, ...opts });
  if (!made.ok) throw new Error(made.error);
  return { code: made.booking.code, phone: who, date: made.booking.date };
}

/** Each customer read by code, as its page asks for it (`extra` the rest of its address). */
const READS = [
  { name: "the lookup", route: lookup, path: "/api/bookings" },
  { name: "the extras", route: extras, path: "/api/bookings/extras" },
  { name: "the make-ups", route: makeups, path: "/api/bookings/makeups" },
  { name: "taking somebody off", route: withdraw, path: "/api/bookings/withdraw" },
  { name: "booking again", route: again, path: "/api/bookings/again" },
  { name: "renewing", route: renew, path: "/api/bookings/renew" },
  { name: "can't come", route: absence, path: "/api/bookings/absence" },
  { name: "moving a class place", route: movePlace, path: "/api/bookings/move-place" },
  { name: "changing the time", route: reschedule, path: "/api/bookings/reschedule", extra: true },
] as const;

beforeAll(async () => {
  const v = await createVenue({ name: "Header Hall", area: "PJ", address: "1 Jalan", phone: "0312345678" });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  staffVenue = v.venue.id;
  const admin = await createAdmin({ name: "Header Manager", email: "header-manager@header.test", password: "manager-password-1", venueId: staffVenue, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  staffCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.admin.id)).token}`;
});
beforeEach(() => resetRateLimits());

describe("the shared helper", () => {
  it("puts the phone in its header for the page, never cached, and reads it back from the header alone", () => {
    const init = withBookingPhone("+60 12-345 6789");
    expect(init.cache).toBe("no-store");
    const sent = new Headers(init.headers);
    expect(sent.get(BOOKING_PHONE_HEADER)).toBe(encodeURIComponent("+60 12-345 6789"));
    expect(bookingPhone({ headers: sent })).toBe("+60 12-345 6789");
    expect(bookingPhone(new Request("http://x/api/bookings?code=MS-A&phone=0123456789"))).toBeNull();
    // Sent as typed, unencoded, it is still read.
    expect(bookingPhone({ headers: new Headers({ [BOOKING_PHONE_HEADER]: "0123456789" }) })).toBe("0123456789");
  });

  it("sends the link the page holds with every request about its booking, and none once let go (S38)", () => {
    holdBookingLink("signed-token");
    try {
      expect(new Headers(withBookingPhone("0123456789").headers).get(BOOKING_LINK_HEADER)).toBe("signed-token");
      expect(bookingJsonHeaders()).toEqual({ "Content-Type": "application/json", [BOOKING_LINK_HEADER]: "signed-token" });
      expect(new Headers(withBookingManagement("0123456789", "fresher").headers).get(BOOKING_LINK_HEADER)).toBe("fresher");
    } finally {
      holdBookingLink(null);
    }
    expect(new Headers(withBookingPhone("0123456789").headers).get(BOOKING_LINK_HEADER)).toBeNull();
    expect(bookingJsonHeaders()).toEqual({ "Content-Type": "application/json" });
  });
});

describe("a phone in the address is never read", () => {
  it.each(READS)("by $name: the right number in the address alone is answered as no number", async ({ route, path, ...r }) => {
    const b = await booked();
    const tail = "extra" in r ? `&date=${b.date}` : "";
    const res = await route(get(`${path}?code=${b.code}&phone=${b.phone}${tail}`));
    // The routes the phone is required by refuse it as missing; booking again, which a signed-in account may ask without
    // one, finds nothing to prove the booking is theirs.
    expect(res.status).toBe(path === "/api/bookings/again" ? 404 : 400);
    expect(JSON.stringify(await res.json())).not.toContain(b.code);
  });
});

describe("the phone in its header", () => {
  it("opens the booking as the number typed did, answered privately; a wrong number finds nothing", async () => {
    const b = await booked();
    const res = await lookup(get(`/api/bookings?code=${b.code}`, header(b.phone)));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const found = await res.json();
    expect(found).toMatchObject({ recoveryRequired: true, code: b.code });
    expect(found.booking).toBeUndefined();
    expect(found.link).toBeUndefined();
    expect(JSON.stringify(found)).not.toContain(b.phone);
    expect((await lookup(get(`/api/bookings?code=${b.code}`, header("0100000000")))).status).toBe(404);
    expect((await lookup(get(`/api/bookings?code=${b.code}`))).status).toBe(400);
  });

  it("is what every other read by code takes: each answers, privately, with the booking's link, and a wrong number is not found", async () => {
    const b = await booked();
    const link = { [BOOKING_LINK_HEADER]: bookingLinkToken(b.code, b.date) };
    for (const [route, url] of [
      [extras, `/api/bookings/extras?code=${b.code}`],
      [withdraw, `/api/bookings/withdraw?code=${b.code}`],
      [again, `/api/bookings/again?code=${b.code}`],
      [reschedule, `/api/bookings/reschedule?code=${b.code}&date=${b.date}`],
    ] as const) {
      const res = await route(get(url, { ...header(b.phone), ...link }));
      expect(res.status, url).toBe(200);
      expect(res.headers.get("Cache-Control"), url).toBe("private, no-store");
      expect((await route(get(url, { ...header("0100000000"), ...link }))).status, url).toBe(404);
    }
    // A class place's reads find this court booking by its header too, and answer as before for a booking that is no class
    // place; a wrong number does not find it. (Each is answered for a class place in its own tests, renewing a weekly
    // booking in tests/series-renewal.test.ts.)
    for (const [route, url] of [
      [absence, `/api/bookings/absence?code=${b.code}`],
      [makeups, `/api/bookings/makeups?code=${b.code}`],
      [movePlace, `/api/bookings/move-place?code=${b.code}`],
    ] as const) {
      const res = await route(get(url, { ...header(b.phone), ...link }));
      expect(res.status, url).not.toBe(404);
      expect(res.status, url).not.toBe(403);
      expect((await route(get(url, { ...header("0100000000"), ...link }))).status, url).toBe(404);
    }
  });

  it("is a lookup hint, not permission (S38): every read by code and phone without the link or the account is refused, saying what to do", async () => {
    const b = await booked();
    for (const { name, route, path, ...r } of READS) {
      if (path === "/api/bookings") continue; // the lookup answers the hint alone, as above
      const url = `${path}?code=${b.code}${"extra" in r ? `&date=${b.date}` : ""}`;
      const res = await route(get(url, header(b.phone)));
      expect(res.status, name).toBe(403);
      expect(res.headers.get("Cache-Control"), name).toBe("private, no-store");
      const said = await res.json();
      expect(said.code, name).toBe("BOOKING_MANAGEMENT_REQUIRED");
      expect(JSON.stringify(said), name).not.toContain(b.phone);
      // Another booking's link proves nothing about this one.
      const other = await booked();
      const wrong = await route(get(url, { ...header(b.phone), [BOOKING_LINK_HEADER]: bookingLinkToken(other.code, other.date) }));
      expect(wrong.status, name).toBe(403);
    }
  });

  it("gives no door code by code and phone alone (S38)", async () => {
    const b = await booked();
    const ask = (headers: Record<string, string>) =>
      door(new NextRequest("http://localhost/api/access", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from(), ...headers }, body: JSON.stringify({ code: b.code, phone: b.phone }) }));
    const bare = await ask({});
    expect(bare.status).toBe(403);
    expect((await bare.json()).code).toBe("BOOKING_MANAGEMENT_REQUIRED");
    // With its link it is asked as before (this court has no door, so it is refused for that, not for who asks).
    const linked = await ask({ [BOOKING_LINK_HEADER]: bookingLinkToken(b.code, b.date) });
    expect(linked.status).not.toBe(403);
  });

  it("is answered for the booking's own signed-in account without the link", async () => {
    const user = await registerUser({ name: "Nurul", email: `nurul${++n}@header.test`, phone: phone(), password: "a long enough password" });
    if (!user.ok) throw new Error(user.error);
    const mine = await booked({ userId: user.user.id });
    const cookie = `${SESSION_COOKIE}=${(await createSession(user.user.id)).token}`;
    const res = await extras(get(`/api/bookings/extras?code=${mine.code}`, { ...header(mine.phone), cookie }));
    expect(res.status).toBe(200);
  });

  it("answers a signed-in lookup without a phone the same for another's code as for no code at all", async () => {
    const theirs = await booked();
    const user = await registerUser({ name: "Nurul", email: `nurul${++n}@header.test`, phone: phone(), password: "a long enough password" });
    if (!user.ok) throw new Error(user.error);
    const cookie = `${SESSION_COOKIE}=${(await createSession(user.user.id)).token}`;
    const other = await lookup(get(`/api/bookings?code=${theirs.code}`, { cookie }));
    const none = await lookup(get(`/api/bookings?code=MS-NOWHERE1`, { cookie }));
    expect([other.status, none.status]).toEqual([404, 404]);
    expect(await other.json()).toEqual(await none.json());
    expect(other.headers.get("Cache-Control")).toBe(none.headers.get("Cache-Control"));
  });

  it("still gives way to the booking's link on the lookup, and to the account on booking again", async () => {
    const b = await booked();
    const t = bookingLinkToken(b.code, b.date);
    const byLink = await lookup(get(`/api/bookings?code=${b.code}&t=${t}`));
    expect(byLink.status).toBe(200);
    expect(byLink.headers.get("Cache-Control")).toBe("private, no-store");
    const full = await byLink.json();
    expect(full.booking).toMatchObject({ code: b.code, phone: b.phone });
    expect(new URL(full.link, "http://x").searchParams.get("t")).toBe(t);

    const user = await registerUser({ name: "Nurul", email: `nurul${++n}@header.test`, phone: phone(), password: "a long enough password" });
    if (!user.ok) throw new Error(user.error);
    const mine = await booked({ userId: user.user.id });
    const cookie = `${SESSION_COOKIE}=${(await createSession(user.user.id)).token}`;
    expect((await again(get(`/api/bookings/again?code=${mine.code}`, { cookie }))).status).toBe(200);
  });

  it("is counted against the same lookup limit, by the client's address, as the number in the address was", async () => {
    const b = await booked();
    const address = from();
    for (let i = 0; i < 20; i++) expect((await lookup(get(`/api/bookings?code=${b.code}`, header(b.phone), address))).status).toBe(200);
    // The other reads share the bucket, whatever number is sent.
    expect((await extras(get(`/api/bookings/extras?code=${b.code}`, header(b.phone), address))).status).toBe(429);
    expect((await lookup(get(`/api/bookings?code=${b.code}`, header(b.phone), address))).status).toBe(429);
    expect((await lookup(get(`/api/bookings?code=${b.code}`, header(b.phone)))).status).toBe(200);
  });
});

describe("nothing keeps the header", () => {
  it("an error on such a request is filed by its path, without the number its header carried", async () => {
    const number = "0177999888";
    const err = new TypeError("Cannot read properties of undefined (reading 'court')");
    err.stack = `TypeError: ${err.message}\n    at handler (/app/src/app/api/bookings/route.ts:1:1)`;
    // Next.js hands the hook the request's headers too: none of them is kept.
    await onRequestError(err, { path: "/api/bookings?code=MS-HDR001", method: "GET", headers: { [BOOKING_PHONE_HEADER.toLowerCase()]: number } } as never);
    const kept = await listErrors();
    expect(kept.some((e) => e.path === "/api/bookings")).toBe(true);
    expect(JSON.stringify(kept)).not.toContain(number);
    const rows = await getDb().prepare("SELECT * FROM error_events").all();
    expect(JSON.stringify(rows)).not.toContain(number);
  });
});


describe("staff customer phone privacy (B153)", () => {
  it("ignores old URL numbers and accepts a header for customer lookup, participants, notes and export", async () => {
    const b = await booked();
    const base = "?venueId=" + staffVenue;
    const legacy = "&phone=" + b.phone;
    const auth = { cookie: staffCookie };
    const privateHeaders = { ...auth, ...header(b.phone) };
    const none = await staffLookup(get("/api/admin/customer-lookup" + base + legacy, auth));
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ customers: [] });
    const known = await staffLookup(get("/api/admin/customer-lookup" + base, privateHeaders));
    expect(known.status).toBe(200);
    expect(JSON.stringify(await known.json())).toContain("Nurul");
    expect(known.headers.get("Cache-Control")).toBe("private, no-store");
    for (const [route, url] of [
      [staffParticipants, "/api/admin/participants"],
      [staffNotes, "/api/admin/customer-notes"],
      [staffExport, "/api/admin/data-request"],
    ] as const) {
      expect((await route(get(url + base + legacy, auth))).status, url).toBe(400);
      const res = await route(get(url + base, privateHeaders));
      expect(res.status, url).toBe(200);
      expect(res.headers.get("Cache-Control"), url).toBe("private, no-store");
      expect((await route(get(url + base, header(b.phone)))).status, url).toBe(401);
    }
  });

  it("does not remove a booker from a URL alone; a JSON body removes the intended booker", async () => {
    const number = phone();
    const account = await saveAccount(staffVenue, { name: "Header Company", email: "office@header.test" });
    if (!account.ok) throw new Error(account.error);
    const accountId = account.account.id;
    expect(await addBooker(staffVenue, accountId, { name: "Header Booker", phone: number })).toMatchObject({ ok: true });
    const url = "/api/admin/accounts/bookers";
    const remove = (tail: string, body?: unknown) => staffRemoveBooker(new NextRequest("http://localhost" + url + tail, {
      method: "DELETE", headers: { cookie: staffCookie, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
    expect((await remove("?venueId=" + staffVenue + "&accountId=" + accountId + "&phone=" + number)).status).toBe(400);
    expect(JSON.stringify(await listAccounts(staffVenue))).toContain(number);
    expect((await remove("", { venueId: staffVenue, accountId, phone: number })).status).toBe(200);
    expect(JSON.stringify(await listAccounts(staffVenue))).not.toContain(number);
  });
});

describe("no page asks with the phone in the address", () => {
  it("neither customer nor staff pages put phone numbers in the URL", () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name))
          fs.readFileSync(full, "utf8")
            .split("\n")
            .forEach((line, i) => {
              if (/[?&]phone=/.test(line)) found.push(`${path.relative(process.cwd(), full)}:${i + 1}`);
            });
      }
    };
    walk(path.join(process.cwd(), "src"));
    expect(found).toEqual([]);
  });
});


describe("S38 booking management proof", () => {
  const post = (body: unknown, cookie?: string) => new NextRequest("http://localhost/api/bookings/cancel", {
    method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from(), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

  it("never exposes personal details or mints a link using the phone alone; requires proof for cancellation", async () => {
    const b = await booked();
    const weak = await (await lookup(get(`/api/bookings?code=${b.code}`, header(b.phone)))).json();
    expect(Object.keys(weak).sort()).toEqual(["code", "recoveryRequired", "venue"]);
    expect((await cancel(post({ code: b.code, phone: b.phone, preview: true }))).status).toBe(403);
    expect((await cancel(post({ code: b.code, phone: b.phone }))).status).toBe(403);
    const token = bookingLinkToken(b.code, b.date);
    expect((await cancel(post({ code: b.code, phone: b.phone, token, preview: true }))).status).toBe(200);
    const other = await booked();
    expect((await cancel(post({ code: other.code, phone: other.phone, token, preview: true }))).status).toBe(403);
  });

  it("permits the owning account but not another signed-in customer", async () => {
    const own = await registerUser({ name: "Owner", email: `own${++n}@header.test`, phone: phone(), password: "a long enough password" });
    const other = await registerUser({ name: "Other", email: `other${++n}@header.test`, phone: phone(), password: "a long enough password" });
    if (!own.ok || !other.ok) throw new Error("account");
    const b = await booked({ userId: own.user.id });
    const ownerCookie = `${SESSION_COOKIE}=${(await createSession(own.user.id)).token}`;
    const otherCookie = `${SESSION_COOKIE}=${(await createSession(other.user.id)).token}`;
    const view = await (await lookup(get(`/api/bookings?code=${b.code}`, { cookie: ownerCookie }))).json();
    expect(view.booking.code).toBe(b.code);
    const weak = await (await lookup(get(`/api/bookings?code=${b.code}`, { cookie: otherCookie, ...header(b.phone) }))).json();
    expect(weak.recoveryRequired).toBe(true);
    expect((await cancel(post({ code: b.code, phone: b.phone, preview: true }, otherCookie))).status).toBe(403);
    expect((await cancel(post({ code: b.code, phone: b.phone, preview: true }, ownerCookie))).status).toBe(200);
  });

  it("emails only the address on the booking and deduplicates repeated recovery requests", async () => {
    const email = "booked-address@header.test";
    const booking = await booked({ email });
    const withoutEmail = await booked();
    const request = (code: string, phone: string) => new NextRequest("http://localhost/api/bookings/recover", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": from() },
      body: JSON.stringify({ code, phone, email: "ignored-address@header.test" }),
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const [code, number] of [
        [booking.code, phone()], [withoutEmail.code, withoutEmail.phone],
        [booking.code, booking.phone], [booking.code, booking.phone],
      ]) {
        const response = await recover(request(code, number));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
      }
    } finally {
      vi.useRealTimers();
    }
    const messages = await getDb().prepare("SELECT recipient FROM messages WHERE dedupe_key LIKE 'booking-recovery:%'").all();
    expect(messages).toEqual([{ recipient: email }]);
  });

  it("sends the booking's own link again, which lasts as the booking's link does, and malformed signatures are refused without throwing", () => {
    // D14 (ADR 0109): the link sent again is the booking's own, to 30 days after its day (14 days from now at least), not
    // one that runs out in half an hour; it goes only where the first one went (tests/booking-recovery.test.ts).
    const now = Date.now();
    const day = addDays(todayISO(), 3);
    const token = bookingLinkToken("MS-ABC123", day, now);
    expect(checkBookingLink("MS-ABC123", token, now)).toBe("ok");
    expect(checkBookingLink("MS-ABC123", token, now + 31 * 60_000)).toBe("ok");
    expect(checkBookingLink("MS-ABC123", token, Date.parse(`${day}T00:00:00Z`) + 29 * 86_400_000)).toBe("ok");
    expect(checkBookingLink("MS-ABC123", token, Date.parse(`${day}T23:59:59Z`) + 31 * 86_400_000)).toBe("expired");
    expect(checkBookingLink("MS-ABC123", token + ".extra", now)).toBe("invalid");
    expect(checkBookingLink("MS-ABC123", token.split(".")[0] + "." + "é".repeat(32), now)).toBe("invalid");
  });
});
