import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

// The page reads who is signed in from its cookie: each test says whose session the request carries, or none.
const asked = vi.hoisted(() => ({ session: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: (name: string) => (name === "ms_session" && asked.session ? { name, value: asked.session } : undefined) }),
}));

import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { bookingLinkPath, bookingLinkToken, LINK_DAYS_AFTER } from "../src/lib/booking-access";
import { getDb } from "../src/lib/db";
import { familySessions } from "../src/lib/family-bookings";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite } from "../src/lib/participants";
import { myBookingView, type MyBookingStart } from "../src/lib/my-booking-view";
import { createBooking, createCourt, createVenue, findBooking } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { LanguageProvider } from "../src/components/Language";
import { PRIVATE_PAGE_SOURCES, privatePageHeaders } from "../src/lib/security-headers";
import MyBookingPage, * as page from "../src/app/my-booking/page";
import * as bookingsRoute from "../src/app/api/bookings/route";

/**
 * My Booking drawn on the server (B98; lib/my-booking-view.ts, src/app/my-booking/page.tsx): the booking is in the page
 * only where the request proves it may be, by the booking's own link or by the account whose booking it is; anybody
 * else gets the lookup form, the same for a booking that exists as for one that does not, with nothing of the booking
 * in the HTML or in what the page hands its browser half. The page is never cached and sends no referrer.
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
let n = 0;

const BOOKER = "Siti Quokkawati";
const PHONE = "0171234987";
const VENUE = "Hall Of Quiet Secrets";
const COURT = "Court Quartz";
let code: string;
let accountCode: string;
let owner: { id: number; session: string };
let stranger: { id: number; session: string };
let samePhone: { id: number; session: string };
let courtId: number;

async function account(name: string, phone: string, confirmed = true) {
  const made = await registerUser({ name, email: `mb${++n}@mybooking.test`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (confirmed) await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(made.user.id);
  return { id: made.user.id, email: made.user.email, session: (await createSession(made.user.id)).token };
}

/** The page as the server draws it for this address and session: its HTML, and what it hands the browser. */
async function draw(params: Record<string, string>, session?: string): Promise<{ html: string; start: MyBookingStart }> {
  asked.session = session;
  const el = (await MyBookingPage({ searchParams: Promise.resolve(params) })) as ReactElement<{ start: MyBookingStart }>;
  const html = renderToString(<LanguageProvider locale="en">{el}</LanguageProvider>);
  asked.session = undefined;
  return { html, start: el.props.start };
}

/** A price as the page writes one (RM23, RM 23.00, RM23.00), never just the letters. */
const PRICE = /RM\s?\d/;

/** Nothing of the booking: not its booker, number, venue, court or price, in the HTML or in what the browser is handed. */
function nothingOf(drawn: { html: string; start: MyBookingStart }, opts: { code?: string } = {}) {
  const sent = JSON.stringify(drawn.start);
  for (const secret of [BOOKER, PHONE, VENUE, COURT]) {
    expect(drawn.html, secret).not.toContain(secret);
    expect(sent, secret).not.toContain(secret);
  }
  // No price: an amount, not the letters, which a random booking code can hold (MS-RMQGW8).
  expect(drawn.html).not.toMatch(PRICE);
  expect(sent).not.toMatch(PRICE);
  if (opts.code) {
    expect(drawn.start.found).toBeNull();
    expect(sent).not.toContain(`"code":"${opts.code}","courtId"`);
  }
}

beforeAll(async () => {
  const v = await createVenue({ name: VENUE, area: "Ampang", address: "9 Jalan Senyap", phone: "0312979001", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error("venue");
  const c = await createCourt({ venueId: v.venue.id, name: COURT, sport: "badminton", offPeakRate: 23, peakRate: 23 });
  if (!c.ok) throw new Error("court");
  courtId = c.court.id;
  // A guest's booking, by phone alone; and one made with an account.
  const guest = await createBooking({ courtId: c.court.id, date: day(3), start: 18 * 60, end: 19 * 60, name: BOOKER, phone: PHONE });
  if (!guest.ok) throw new Error(guest.error);
  code = guest.booking.code;
  const made = await account("Owner Person", "0171111001");
  owner = made;
  const own = await createBooking({ courtId: c.court.id, date: day(4), start: 18 * 60, end: 19 * 60, name: BOOKER, phone: PHONE, userId: made.id, email: made.email });
  if (!own.ok) throw new Error(own.error);
  accountCode = own.booking.code;
  stranger = await account("Stranger Person", "0171111002");
  // Phone is not identity: an account holding the booking's own number is not its booker.
  samePhone = await account("Same Number", PHONE);
});

describe("drawn with the booking, where the request proves it", () => {
  it("by the booking's own link, signed out: the booking in the HTML, and no other link made for it", async () => {
    const link = new URL(bookingLinkPath(code, day(3)), "https://book.example.my");
    const drawn = await draw({ code: link.searchParams.get("code")!, t: link.searchParams.get("t")! });
    expect(drawn.start.via).toBe("link");
    expect(drawn.start.signedIn).toBe(false);
    for (const shown of [code, BOOKER, VENUE, COURT, "RM23"]) expect(drawn.html, shown).toContain(shown);
    // The page sends no link of its own: the only token is the one the address already carries.
    expect(JSON.stringify(drawn.start)).not.toContain(link.searchParams.get("t")!);
    expect(drawn.start.found).not.toHaveProperty("link");
  });

  it("by the signed-in account whose booking it is, with the code alone; its list drawn too", async () => {
    const drawn = await draw({ code: accountCode }, owner.session);
    expect(drawn.start.via).toBe("account");
    for (const shown of [accountCode, BOOKER, VENUE, COURT]) expect(drawn.html, shown).toContain(shown);
    expect(drawn.start.mine?.map((b) => b.code)).toEqual([accountCode]);
    // Signed in at the page itself: its list, nothing to ask in the browser.
    const list = await draw({}, owner.session);
    expect(list.start.found).toBeNull();
    expect(list.html).toContain(accountCode);
    expect(list.html).toContain('data-testid="my-bookings"');
    expect(list.html).not.toContain('data-testid="my-booking-to-account"');
  });

  it("what it shows of the booking is what the signed-link lookup answers, but the link", async () => {
    const res = await bookingsRoute.GET(
      new NextRequest(`http://localhost/api/bookings?code=${encodeURIComponent(code)}&t=${new URL(bookingLinkPath(code, day(3)), "https://book.example.my").searchParams.get("t")}`, { headers: { "x-forwarded-for": "10.97.0.1" } })
    );
    const { link, ...answered } = (await res.json()) as Record<string, unknown>;
    expect(typeof link).toBe("string");
    expect(JSON.parse(JSON.stringify(await myBookingView((await findBooking(code, PHONE))!)))).toEqual(answered);
  });
});

describe("drawn without it otherwise: the lookup form, as for a code that does not exist", () => {
  const NOWHERE = "MS-ZZZZZ9";
  /** The page for a code that does not exist, with the asked code in its place: what a booking that exists must look like. */
  const asNowhere = (drawn: { html: string }) => drawn.html.split(NOWHERE).join(code);

  it("signed out with a code alone", async () => {
    const real = await draw({ code });
    nothingOf(real, { code });
    expect(real.html).toBe(asNowhere(await draw({ code: NOWHERE })));
    expect(real.html).toContain("Find my booking");
  });

  it("another account, signed in: a guest's booking, and another account's", async () => {
    for (const asking of [stranger, samePhone]) {
      const guestBooking = await draw({ code }, asking.session);
      nothingOf(guestBooking, { code });
      expect(guestBooking.start.via).toBeNull();
      const theirs = await draw({ code: accountCode }, asking.session);
      expect(theirs.start.found).toBeNull();
      expect(theirs.html).not.toContain(BOOKER);
      // Its own list is its own: none of these.
      expect(guestBooking.start.mine).toEqual([]);
    }
    const real = await draw({ code }, stranger.session);
    const none = await draw({ code: NOWHERE }, stranger.session);
    expect(real.html).toBe(asNowhere(none));
  });

  it("a guardian of the child on another guardian's booking: the family's sessions show it, this page none of it", async () => {
    const mum = await account("Mum Rahimah", "0171111003");
    const dad = await account("Dad Rahim", "0171111004");
    const kid = await addManaged(mum.id, { displayName: "Kid Aqilah", relationship: "parent", authority: true }, "Mum Rahimah");
    if (!kid.ok) throw new Error(kid.error);
    const { code: invite } = (await createInvite({ id: mum.id, name: "Mum Rahimah" }, kid.person.id, "guardian")) as { code: string };
    const accepted = await acceptInvite({ id: dad.id, name: "Dad Rahim" }, { code: invite, relationship: "parent", authority: true });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted));
    const made = await createBooking({
      courtId,
      date: day(5),
      start: 9 * 60,
      end: 10 * 60,
      name: "Mum Rahimah",
      phone: "0171111003",
      email: mum.email,
      userId: mum.id,
      participants: [{ id: kid.person.id, name: "Kid Aqilah" }],
      customerTakesPart: false,
    });
    if (!made.ok) throw new Error(made.error);
    expect((await familySessions(dad.id)).map((f) => f.bookingId)).toContain(made.booking.id);
    const drawn = await draw({ code: made.booking.code }, dad.session);
    expect(drawn.start.found).toBeNull();
    for (const secret of ["Mum Rahimah", "0171111003", "Kid Aqilah", VENUE, COURT]) {
      expect(drawn.html, secret).not.toContain(secret);
      expect(JSON.stringify(drawn.start), secret).not.toContain(secret);
    }
    expect(drawn.html).not.toMatch(PRICE);
    // Its booker sees it.
    expect((await draw({ code: made.booking.code }, mum.session)).html).toContain("Kid Aqilah");
  });

  it("a forged link, another booking's link, or a link with its code changed", async () => {
    const other = bookingLinkToken(accountCode, day(4));
    for (const t of ["abc.def", `${"z".repeat(6)}.${"0".repeat(32)}`, other]) {
      const drawn = await draw({ code, t });
      nothingOf(drawn, { code });
      expect(drawn.start.refused?.error).toBe("Booking not found. Check the code and phone number.");
      expect(drawn.html).toBe(asNowhere(await draw({ code: NOWHERE, t })));
    }
  });

  it("another booking's link with the account's own code put in it opens nothing, even for that account; its own link run out still opens it", async () => {
    // The UAT "Links AL" stranger: signed in, holding somebody else's link with her own booking's code in it.
    const forged = await draw({ code: accountCode, t: bookingLinkToken(code, day(3)) }, owner.session);
    expect(forged.start.found).toBeNull();
    expect(forged.start.via).toBeNull();
    expect(forged.start.refused?.error).toBe("Booking not found. Check the code and phone number.");
    expect(forged.html).toContain("This link did not open a booking");
    // Her own booking's link, run out: the account it belongs to is proof enough on its own.
    const longAgo = Date.now() - (LINK_DAYS_AFTER + 30) * 86_400_000;
    const ran = await draw({ code: accountCode, t: bookingLinkToken(accountCode, addDays(todayISO(ZONE), -(LINK_DAYS_AFTER + 30)), longAgo) }, owner.session);
    expect(ran.start.via).toBe("account");
    expect(JSON.stringify(ran.start.found)).toContain(accountCode);
  });

  it("a link that has run out says so, and shows nothing of the booking", async () => {
    const longAgo = Date.now() - (LINK_DAYS_AFTER + 30) * 86_400_000;
    const t = bookingLinkToken(code, addDays(todayISO(ZONE), -(LINK_DAYS_AFTER + 30)), longAgo);
    const drawn = await draw({ code, t });
    nothingOf(drawn, { code });
    expect(drawn.start.refused?.code).toBe("Q8A_LINK_EXPIRED");
    expect(drawn.html).toContain("This link has run out.");
  });

  it("a session that is not one: drawn as signed out", async () => {
    const drawn = await draw({ code: accountCode }, "f".repeat(64));
    expect(drawn.start.signedIn).toBe(false);
    nothingOf(drawn, { code: accountCode });
  });
});

describe("never kept, never passed on", () => {
  it("is drawn for each request, with no referrer, out of search engines", () => {
    expect(page.dynamic).toBe("force-dynamic");
    expect(page.metadata).toMatchObject({ referrer: "no-referrer", robots: { index: false, follow: false } });
  });

  it("sends Cache-Control: private, no-store and Referrer-Policy: no-referrer, after the headers every page gets", async () => {
    expect(PRIVATE_PAGE_SOURCES).toContain("/my-booking");
    const sent = new Map(privatePageHeaders().map((h) => [h.key, h.value]));
    expect(sent.get("Cache-Control")).toBe("private, no-store");
    expect(sent.get("Referrer-Policy")).toBe("no-referrer");
    const rules = await (await import("../next.config")).default.headers!();
    const mine = rules.findIndex((r) => r.source === "/my-booking");
    expect(mine).toBeGreaterThan(rules.findIndex((r) => r.source === "/:path*"));
    expect(rules[mine].headers).toEqual(privatePageHeaders());
    // So do the pages whose address is a link's secret, and the account's own plans and requests.
    for (const source of ["/plan/:id", "/split/:token", "/checkin/:token", "/my-plans", "/make-it-happen"]) {
      const rule = rules.findIndex((r) => r.source === source);
      expect(rule, source).toBeGreaterThan(rules.findIndex((r) => r.source === "/:path*"));
      expect(rules[rule].headers, source).toEqual(privatePageHeaders());
    }
  });

  it("the session cookie's name is the one the page reads", () => {
    expect(SESSION_COOKIE).toBe("ms_session");
  });
});
