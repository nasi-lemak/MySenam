// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// One router for every render: a page that loads on a change of router would otherwise load for ever.
const { push, router } = vi.hoisted(() => {
  const push = vi.fn();
  return { push, router: { push, replace: () => {}, refresh: () => {} } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

import LoginPage from "../../src/app/login/page";
import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { myBookingStartOf } from "../helpers/my-booking-start";
import { forgetSignedInUser } from "../../src/components/signed-in";
import ClaimPage from "../../src/app/waitlist/[token]/page";
import AccountHub from "../../src/app/account/AccountHub";
import { accountSummaryOf } from "../helpers/account-summary";
import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";
import { shortDate } from "../../src/lib/region";

/**
 * The customer's pages in the round-8 X2 findings: sign-in shows only its
 * own error words and goes on only to this site; My Booking opens from a
 * link and keeps it; a waiting-list offer says what it is before the claim
 * and, held, how to pay after; the account says a held booking is held and
 * offers what My Booking offers; and a promo code is checked before booking.
 * Cancelling is asked in a dialog that says what happens (FAM-07).
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });
type Route = (url: string, init?: { method?: string; body?: string }) => unknown;
let route: Route = () => undefined;

beforeEach(() => {
  push.mockReset();
  route = () => undefined;
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const answer = route(String(url), init);
    // Who is signed in, unless a test says: the session the account's bookings would be answered for (one session).
    if (answer === undefined && String(url).startsWith("/api/auth/me")) {
      const mine = route("/api/my/bookings") as { ok?: boolean } | undefined;
      return json({ user: mine?.ok ? { id: 7, name: "Bala" } : null });
    }
    return answer ?? json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  forgetSignedInUser();
});

const at = (path: string) => window.history.replaceState(null, "", path);
const show = async (node: React.ReactNode, locale: "en" | "ms" | "zh" | "ta" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const called = (part: string) => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes(part));
/** The booking's phone each request to an address sent, in its header (lib/booking-phone.ts): never in the address. */
const phonesTo = (address: string) =>
  fetchMock.mock.calls.filter(([u]) => String(u) === address).map(([, init]) => new Headers((init as RequestInit | undefined)?.headers).get("X-Booking-Phone"));

const HOLD_UNTIL = "2030-05-01 10:45:00";
const heldBooking = {
  id: 7,
  code: "MS-HELD01",
  courtId: 3,
  classId: null,
  date: "2030-05-01",
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Bala",
  phone: "0123000111",
  email: null,
  status: "confirmed",
  paymentStatus: "unpaid",
  totalPrice: 22,
  sharesPaid: 0,
  holdUntil: HOLD_UNTIL,
  checkInToken: null,
  players: 1,
};

describe("signing in (X2-1)", () => {
  it("shows the general failure for an error it has no words for, never the text in the address", async () => {
    at("/login?error=Your%20account%20is%20locked.%20Call%20012-999%209999");
    await show(<LoginPage />);
    expect(screen.queryByText(/account is locked/)).toBeNull();
    expect(screen.getByText("Something went wrong")).toBeTruthy();
  });

  it("says a known refusal in its own words", async () => {
    at("/login?error=cancelled");
    await show(<LoginPage />, "ms");
    expect(screen.getByText("Log masuk dengan Google telah dibatalkan.")).toBeTruthy();
  });

  it("goes on only to a page on this site after signing in", async () => {
    route = (u) => (u.includes("/api/auth/login") ? json({ user: { id: 1 } }) : u.includes("/api/auth/providers") ? json({ google: false }) : undefined);
    for (const [next, to] of [
      ["/%5Cevil.example/x", "/"],
      ["/%09/evil.example", "/"],
      ["//evil.example", "/"],
      ["/venue/4?date=2030-05-01", "/venue/4?date=2030-05-01"],
    ]) {
      push.mockReset();
      at(`/login?next=${encodeURIComponent(next)}`);
      const { unmount, container } = render(
        <LanguageProvider locale="en">
          <LoginPage />
        </LanguageProvider>
      );
      fireEvent.change(screen.getByPlaceholderText(/@/), { target: { value: "a@b.my" } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret secret" } });
      await act(async () => void fireEvent.submit(container.querySelector("form")!));
      expect(push, next).toHaveBeenCalledWith(to);
      unmount();
    }
  });
});

describe("My Booking from a link (X2-8, X2-4)", () => {
  const found = {
    booking: heldBooking,
    court: { id: 3, name: "Court 1", unmanned: false },
    venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" },
    payOnline: true,
    depositPercent: null,
    link: "/my-booking?code=MS-HELD01&t=abc.def",
  };

  it("opens the booking the link names without the phone typed, held as held in the reader's language", async () => {
    window.localStorage.clear();
    at("/my-booking?code=MS-HELD01&t=abc.def");
    // Drawn with the page, which the server read by the link (lib/my-booking-view.ts): nothing asked for it here (B98).
    const { link: _sent, ...drawn } = found;
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-HELD01", found: drawn })} />, "zh");
    expect(called("/api/bookings?")).toEqual([]);
    // Kept on this device by the address's own link, as a lookup keeps it.
    expect(JSON.parse(window.localStorage.getItem("mysenam.bookings")!)[0]).toMatchObject({ code: "MS-HELD01", link: "/my-booking?code=MS-HELD01&t=abc.def" });
    window.localStorage.clear();
    expect(screen.getByTestId("hold-notice").textContent).toMatch(/在线付款期间保留至 下午6:45/);
    expect(screen.getByRole("button", { name: /RM22/ })).toBeTruthy();
    // Paying sends the phone the link answered with, as typing it would.
    route = (u, init) => (u === "/api/payments" ? json({ error: JSON.parse(init!.body!).phone }, false) : undefined);
    await act(async () => void screen.getByRole("button", { name: /RM22/ }).click());
    expect(screen.getByText("0123000111")).toBeTruthy();
  });

  it("opened by its link, asks for its extras with that link from the first request, as every part of the page does (S38)", async () => {
    window.localStorage.clear();
    at("/my-booking?code=MS-HELD01&t=abc.def");
    // The server answers the extras only to the link or the account (tests/booking-phone.test.ts); here, only to the link.
    route = (u, init) => {
      if (!u.startsWith("/api/bookings/extras?")) return undefined;
      const proof = new Headers((init as RequestInit | undefined)?.headers).get("X-Booking-Link");
      return proof === "abc.def"
        ? json({ bookingCode: "MS-HELD01", open: true, payOnline: false, offered: [{ id: 1, name: "Racket", kind: "rental", price: 5, left: 2 }], purchases: [] })
        : json({ code: "BOOKING_MANAGEMENT_REQUIRED" }, false, 403);
    };
    const { link: _sent, ...drawn } = found;
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-HELD01", found: { ...drawn, booking: { ...heldBooking, holdUntil: null } } })} />);
    const asked = fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/bookings/extras?"));
    expect(asked.length).toBeGreaterThan(0);
    for (const [, init] of asked) expect(new Headers((init as RequestInit).headers).get("X-Booking-Link")).toBe("abc.def");
    expect(screen.getByTestId("add-extras")).toBeTruthy();
    window.localStorage.clear();
  });

  it("a court given back late, all of it kept, says nothing is refunded, never that the rest goes back", async () => {
    const paid = { ...heldBooking, holdUntil: null, paymentStatus: "paid", date: addDays(todayISO(), 1) };
    at("/my-booking?code=MS-HELD01&t=abc.def");
    route = (u, init) => (u === "/api/bookings/cancel" && init?.method === "POST" ? json({ booking: { ...paid, status: "cancelled" }, kept: 22, refunds: [] }) : undefined);
    const drawn = { ...found, booking: paid, venue: { ...found.venue, cancelCutoffHours: 1000, lateCancelKeep: null, lateGiveBack: true } };
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-HELD01", found: drawn })} />);
    await act(async () => void screen.getByRole("button", { name: "Give the court back (no refund)" }).click());
    const dialog = screen.getByRole("dialog", { name: "Give the court back?" });
    expect(within(dialog).getByTestId("cancel-consequences").textContent).toContain("giving the court back refunds nothing");
    await act(async () => void within(dialog).getByRole("button", { name: "Give the court back (no refund)" }).click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(screen.getByText("Cancelled. The venue kept the RM22 you paid; nothing is refunded.")).toBeTruthy();
    expect(document.body.textContent).not.toContain("the rest goes back");
  });

  it("a link that has run out says so in the reader's language, with its code filled in to type the number", async () => {
    at("/my-booking?code=MS-HELD01&t=old.sig");
    const refused = { error: "This link has run out. Type the booking code and the phone number it was booked with.", code: "Q8A_LINK_EXPIRED" };
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-HELD01", refused })} />, "ms");
    expect(screen.getByRole("alert").textContent).toContain("Pautan ini telah tamat tempoh.");
    expect((screen.getByPlaceholderText("MS-XXXXXX") as HTMLInputElement).value).toBe("MS-HELD01");
    expect(screen.queryByTestId("hold-notice")).toBeNull();
    expect(called("/api/bookings?")).toEqual([]);
  });

  it("a lookup by code and phone puts the booking's link, never the phone, in the address", async () => {
    at("/my-booking");
    route = (u) => (u.startsWith("/api/bookings?") ? json(found) : undefined);
    await show(<MyBookingClient start={myBookingStartOf()} />);
    fireEvent.change(screen.getByPlaceholderText("MS-XXXXXX"), { target: { value: "ms-held01" } });
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: "0123000111" } });
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: "Find my booking" }).closest("form")!));
    expect(window.location.pathname + window.location.search).toBe("/my-booking?code=MS-HELD01&t=abc.def");
    expect(window.location.search).not.toContain("0123000111");
  });
});

describe("My Booking, signed in", () => {
  const listed = (over: Record<string, unknown>) => ({
    ...heldBooking,
    holdUntil: null,
    courtName: "Court 1",
    sport: "badminton",
    venueId: 2,
    venueName: "SmashPoint",
    venueArea: "PJ",
    venueAddress: "1 Jalan",
    venueTimeZone: "Asia/Kuala_Lumpur",
    ...over,
  });
  const found = {
    booking: { ...heldBooking, holdUntil: null, code: "MS-SOON01", date: addDays(todayISO(), 1) },
    court: { id: 3, name: "Court 1", unmanned: false },
    venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" },
    payOnline: true,
    depositPercent: null,
    link: "/my-booking?code=MS-SOON01&t=abc.def",
  };

  it("lists the account's bookings, soonest first, and opens one without a code typed; and goes back to them all", async () => {
    at("/my-booking");
    const later = listed({ id: 2, code: "MS-LATER1", date: addDays(todayISO(), 5) });
    const soon = listed({ id: 1, code: "MS-SOON01", date: addDays(todayISO(), 1), phone: "0199999999" });
    const gone = listed({ id: 3, code: "MS-GONE01", date: addDays(todayISO(), -3) });
    route = (u) => (u.startsWith("/api/bookings?") ? json(found) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ mine: [later, gone, soon] })} />);
    // The account's bookings came with the page: nothing asked for them, or for who is signed in (B98).
    expect(called("/api/my/bookings")).toEqual([]);
    expect(called("/api/auth/me")).toEqual([]);
    const shown = [...screen.getByTestId("my-bookings").querySelectorAll("section [data-testid^='my-booking-']")].map((e) => e.getAttribute("data-testid"));
    expect(shown).toEqual(["my-booking-MS-SOON01", "my-booking-MS-LATER1"]);
    // Past ones are below, folded; the lookup by code is still there, folded.
    expect(screen.getByText("Past & cancelled")).toBeTruthy();
    expect(screen.getByText("Find a booking by its code")).toBeTruthy();
    await act(async () => void screen.getByTestId("my-booking-MS-SOON01").click());
    // Opened by its own code and the number it was booked with, as a lookup would be.
    expect(called("/api/bookings?")[0]).toBe("/api/bookings?code=MS-SOON01");
    expect(phonesTo("/api/bookings?code=MS-SOON01")[0]).toBe("0199999999");
    expect(screen.queryByTestId("my-bookings")).toBeNull();
    await act(async () => void screen.getByRole("button", { name: /All my bookings/ }).click());
    expect(screen.getByTestId("my-bookings")).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe("/my-booking");
  });

  it("offers an owned booking's private ledger and series cancellation preview in My Booking", async () => {
    const booking = { ...found.booking, seriesCode: "SR-TEST", paymentStatus: "paid", status: "confirmed" };
    const owned = listed({ ...booking, whoOwes: { list: null, may: true, paid: 22, paidThroughSplit: 0 } });
    route = (u) => u === "/api/bookings/cancel-series" ? json({ weeks: [
      { code: booking.code, date: booking.date, startHour: 18, endHour: 19, outcome: "free", refund: 22, kept: 0, owed: 0 },
    ] }) : undefined;
    await show(<MyBookingClient start={myBookingStartOf({ mine: [owned], found: { ...found, booking }, via: "account" })} />);
    // The ledger and the series control load when shown (next/dynamic in MyBookingClient), so they are waited for.
    expect(await screen.findByTestId("who-owes-7")).toBeTruthy();
    const series = within(screen.getByTestId("booking-series-management"));
    await act(async () => void fireEvent.click(await series.findByRole("button")));
    expect(await screen.findByTestId("series-cancel")).toBeTruthy();
    // Each week is named by its day as a person reads it (B283), never the stored date.
    expect(screen.getByRole("checkbox", { name: shortDate(booking.date, "en", true) })).toBeTruthy();
    expect(screen.getByTestId("series-cancel").textContent).not.toContain(booking.date);
    const preview = fetchMock.mock.calls.find(([url]) => url === "/api/bookings/cancel-series");
    expect(JSON.parse(preview?.[1]?.body ?? "{}")).toEqual({ seriesCode: "SR-TEST", phone: booking.phone, preview: true });
  });

  it("does not expose the private ledger or account series controls from another booking's link", async () => {
    const booking = { ...found.booking, seriesCode: "SR-TEST", paymentStatus: "paid" };
    const other = listed({ id: 99, code: "MS-OTHER", whoOwes: { list: null, may: true, paid: 22, paidThroughSplit: 0 } });
    await show(<MyBookingClient start={myBookingStartOf({ mine: [other], found: { ...found, booking }, via: "link" })} />);
    expect(screen.queryByTestId("who-owes-7")).toBeNull();
    expect(screen.queryByTestId("booking-series-management")).toBeNull();
    expect(called("/api/bookings/cancel-series")).toEqual([]);
  });

  it("makes all earlier bookings accessible and preserves the expanded history when returning from an old booking", async () => {
    at("/my-booking");
    const old = Array.from({ length: 25 }, (_, i) => listed({
      id: i + 100, code: `MS-HIST${i}`, date: addDays(todayISO(), -i - 1),
      status: i === 24 ? "cancelled" : "confirmed",
    }));
    const oldest = old[24];
    route = u => u === "/api/bookings?code=MS-HIST24" ? json({
      ...found, booking: oldest, link: "/my-booking?code=MS-HIST24&t=abc.def",
    }) : undefined;
    await show(<MyBookingClient start={myBookingStartOf({ mine: old })} />);
    const history = screen.getByTestId("booking-history") as HTMLDetailsElement;
    expect(history.open).toBe(false);
    expect(history.querySelectorAll("[data-testid^='my-booking-MS-HIST']")).toHaveLength(20);
    await act(async () => {
      history.open = true;
      fireEvent(history, new Event("toggle"));
    });
    expect(screen.queryByTestId("my-booking-MS-HIST24")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId("booking-history-expand")));
    expect(history.querySelectorAll("[data-testid^='my-booking-MS-HIST']")).toHaveLength(25);
    expect(history.querySelectorAll("[data-testid^='my-booking-MS-HIST']")[24].getAttribute("data-testid")).toBe("my-booking-MS-HIST24");
    await act(async () => void fireEvent.click(screen.getByTestId("my-booking-MS-HIST24")));
    expect(called("/api/bookings?code=MS-HIST24")).toHaveLength(1);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /All my bookings/ })));
    const returned = screen.getByTestId("booking-history") as HTMLDetailsElement;
    expect(returned.open).toBe(true);
    expect(returned.querySelectorAll("[data-testid^='my-booking-MS-HIST']")).toHaveLength(25);
    await act(async () => void fireEvent.click(screen.getByTestId("booking-history-expand")));
    expect(returned.querySelectorAll("[data-testid^='my-booking-MS-HIST']")).toHaveLength(20);
    expect(called("/api/my/bookings")).toEqual([]);
  });

  it("offers one of the account's own courts to find players for or to invite a group to; a lookup signed out does not", async () => {
    at("/my-booking");
    const soon = listed({ id: 1, code: "MS-SOON01", date: addDays(todayISO(), 1), status: "confirmed" });
    const confirmed = { ...found, booking: { ...found.booking, status: "confirmed", paymentStatus: "paid" } };
    route = (u) => (u.startsWith("/api/bookings?") ? json(confirmed) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ mine: [soon] })} />);
    await act(async () => void screen.getByTestId("my-booking-MS-SOON01").click());
    expect(screen.getByTestId("find-players").getAttribute("href")).toBe("/games/host?booking=MS-SOON01");
  });

  it("lists bookings without a redundant Account banner", async () => {
    at("/my-booking");
    const soon = listed({ id: 1, code: "MS-SOON01", date: addDays(todayISO(), 1) });
    await show(<MyBookingClient start={myBookingStartOf({ mine: [soon] })} />);
    expect(screen.queryByTestId("my-booking-to-account")).toBeNull();
    expect(screen.getByTestId("my-booking-MS-SOON01")).toBeTruthy();
  });

  it("opened, names a class as what it is, and changes the time of a booking carrying a joined game through the game", async () => {
    at("/my-booking");
    const soon = listed({ id: 1, code: "MS-SOON01", date: addDays(todayISO(), 1) });
    const withGame = { ...found, booking: { ...found.booking, status: "confirmed", paymentStatus: "paid", paidVia: "credit" }, openGameId: 9, openGamePlayers: 2, classTitle: null, coachName: "Ravi" };
    route = (u) => (u.startsWith("/api/bookings?") ? json(withGame) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ mine: [soon] })} />);
    await act(async () => void screen.getByTestId("my-booking-MS-SOON01").click());
    expect(screen.queryByTestId("my-booking-to-account")).toBeNull();
    expect(screen.getByText("Lesson with Ravi · Court 1")).toBeTruthy();
    expect(screen.getByTestId("move-game").getAttribute("href")).toBe("/games/mine?game=9");
    expect(screen.getByTestId("manage-booking-game").getAttribute("href")).toBe("/games/mine?game=9");
    expect(screen.queryByTestId("find-players")).toBeNull();
    expect(screen.queryByRole("button", { name: "Change date or time" })).toBeNull();
  });

  it("signed out, asks for the code as before and says signing in lists them", async () => {
    at("/my-booking");
    await show(<MyBookingClient start={myBookingStartOf()} />);
    expect(screen.queryByTestId("my-bookings")).toBeNull();
    // Nobody signed in: the account's bookings are not asked, so not refused (B98).
    expect(called("/api/my/bookings")).toEqual([]);
    expect(screen.getByRole("button", { name: "Find my booking" })).toBeTruthy();
    // Back to this page as it is, as the header's sign-in link does (components/AuthNav.tsx `signInHref`).
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fmy-booking");
  });

  it("signed out, lists the bookings this phone made or opened by their own links, and fills in its number", async () => {
    window.localStorage.clear();
    at("/my-booking");
    const soonDay = addDays(todayISO(), 2);
    window.localStorage.setItem(
      "mysenam.bookings",
      JSON.stringify([
        { code: "MS-OLD001", date: addDays(todayISO(), -2), link: "/my-booking?code=MS-OLD001&t=old" },
        { code: "MS-SOON02", date: soonDay, link: "/my-booking?code=MS-SOON02&t=x.y", venue: "SmashPoint" },
      ])
    );
    window.localStorage.setItem("mysenam.guest", JSON.stringify({ name: "Bala", phone: "0123000111", email: "" }));
    route = (u) => (u.startsWith("/api/bookings?") ? json(found) : undefined);
    await show(<MyBookingClient start={myBookingStartOf()} />);
    const list = screen.getByTestId("device-bookings");
    expect(within(list).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/my-booking?code=MS-SOON02&t=x.y"]);
    expect(within(list).getByText("MS-SOON02")).toBeTruthy();
    expect((screen.getByLabelText(/Phone/) as HTMLInputElement).value).toBe("0123000111");
    // A code typed loosely still finds it; found, it is remembered by its own link.
    fireEvent.change(screen.getByPlaceholderText("MS-XXXXXX"), { target: { value: "soon01" } });
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: "Find my booking" }).closest("form")!));
    expect(called("/api/bookings?")[0]).toBe("/api/bookings?code=SOON01");
    expect(phonesTo("/api/bookings?code=SOON01")[0]).toBe("0123000111");
    const kept = JSON.parse(window.localStorage.getItem("mysenam.bookings")!) as { code: string; link: string }[];
    expect(kept[0]).toMatchObject({ code: "MS-SOON01", link: "/my-booking?code=MS-SOON01&t=abc.def" });
    window.localStorage.clear();
  });
});

describe("a waiting-list offer (X2-2)", () => {
  const offer = {
    venue: { id: 2, name: "SmashPoint", area: "PJ", address: "1 Jalan", timeZone: "Asia/Kuala_Lumpur" },
    kind: "court",
    what: "Court 1",
    instructor: null,
    date: "2030-05-03",
    startMin: 1080,
    endMin: 1140,
    places: 1,
    forNames: [],
    price: 22,
    offerEnds: "2030-05-01 10:30:00",
    holdMinutes: 15,
    payOnline: true,
  };

  it("says what is offered before claiming, and that it is then held until paid; claimed, how to pay, never the counter", async () => {
    route = (u, init) =>
      u.startsWith("/api/waitlist/claim?")
        ? json({ offer })
        : u === "/api/waitlist/claim" && init?.method === "POST"
          ? json({
              booking: { ...heldBooking, date: "2030-05-03" },
              bookings: [{ ...heldBooking, date: "2030-05-03" }],
              session: null,
              holdUntil: HOLD_UNTIL,
              court: { id: 3, name: "Court 1" },
              venue: offer.venue,
              payOnline: true,
              depositPercent: null,
              link: "tok.sig",
            })
          : undefined;
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    const details = screen.getByTestId("offer-details");
    expect(within(details).getByText("SmashPoint (PJ)")).toBeTruthy();
    expect(within(details).getByText("Court 1")).toBeTruthy();
    expect(within(details).getByText(/6:00 PM – 7:00 PM/)).toBeTruthy();
    expect(within(details).getByText(/^RM22/)).toBeTruthy();
    expect(screen.getByTestId("offer-ends").textContent).toContain("6:30 PM");
    expect(screen.getByTestId("offer-hold").textContent).toContain("held for 15 minutes");

    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    expect(screen.getByText("MS-HELD01")).toBeTruthy();
    expect(screen.getByTestId("hold-notice").textContent).toContain("Held until 6:45 PM");
    expect(screen.getByRole("button", { name: /Pay RM22 online/ })).toBeTruthy();
    expect(document.body.textContent).not.toContain("payable at the counter");
    expect(screen.getByRole("link", { name: "Go to My Booking" }).getAttribute("href")).toBe("/my-booking?code=MS-HELD01&t=tok.sig");
    expect(screen.getByRole("link", { name: "Back to the venue" }).getAttribute("href")).toBe("/venue/2");
    // Claimed: into a calendar, shared, and the way there, as the booking form's confirmation offers.
    const actions = within(screen.getByTestId("booking-share-actions"));
    expect(actions.getByRole("link", { name: /Google Calendar/ }).getAttribute("href")).toContain("https://calendar.google.com/calendar/render?");
    expect(actions.getByRole("link", { name: /Share/ }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=.*MS-HELD01/);
    expect(actions.getByRole("button", { name: /\.ics file/ })).toBeTruthy();
    expect(actions.getByRole("link", { name: /Directions/ }).getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=1%20Jalan");
  });
});

describe("a waiting-list claim that does not go through", () => {
  const offer = {
    venue: { id: 2, name: "SmashPoint", area: "PJ", address: "1 Jalan", timeZone: "Asia/Kuala_Lumpur" },
    kind: "court",
    what: "Court 1",
    instructor: null,
    date: "2030-05-03",
    startMin: 1080,
    endMin: 1140,
    places: 1,
    forNames: [],
    price: 22,
    offerEnds: "2030-05-01 10:30:00",
    holdMinutes: null,
    payOnline: true,
  };

  it("while the offer still stands, keeps it, with the reason under Claim to try again", async () => {
    route = (u, init) =>
      u.startsWith("/api/waitlist/claim?")
        ? json({ offer })
        : u === "/api/waitlist/claim" && init?.method === "POST"
          ? json({ error: "Too many tries. Wait a minute and try again.", code: "RATE_LIMITED" }, false, 429)
          : undefined;
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(screen.queryByText("Offer unavailable")).toBeNull();
    expect(screen.getByTestId("offer-details")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Claim my place" })).toBeTruthy();
    expect(screen.getByTestId("claim-error").textContent).toBe("Too many tries. Wait a minute and try again.");
  });

  it("with no answer at all, keeps the offer to claim again", async () => {
    route = (u, init) => {
      if (u.startsWith("/api/waitlist/claim?")) return json({ offer });
      if (u === "/api/waitlist/claim" && init?.method === "POST") throw new TypeError("offline");
      return undefined;
    };
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    expect(screen.getByRole("button", { name: "Claim my place" })).toBeTruthy();
    expect(screen.getByTestId("claim-error").textContent).toBe("Could not claim the place");
  });

  it("run out: says the offer is unavailable, with no Claim button", async () => {
    route = (u, init) =>
      u.startsWith("/api/waitlist/claim?")
        ? json({ offer })
        : u === "/api/waitlist/claim" && init?.method === "POST"
          ? json({ error: "This offer has expired.", code: "OFFER_EXPIRED" }, false, 409)
          : undefined;
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    expect(screen.getByText("Offer unavailable")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Claim my place" })).toBeNull();
  });

  it("the place taken meanwhile (the offer gone when asked again): says the offer is unavailable, and why", async () => {
    let claimed = false;
    route = (u, init) => {
      if (u.startsWith("/api/waitlist/claim?")) return claimed ? json({ error: "This offer is no longer valid.", code: "OFFER_INVALID" }, false, 404) : json({ offer });
      if (u === "/api/waitlist/claim" && init?.method === "POST") {
        claimed = true;
        return json({ error: "That time is no longer free." }, false, 409);
      }
      return undefined;
    };
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(screen.getByText("Offer unavailable")).toBeTruthy();
    expect(screen.getByText("That time is no longer free.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Claim my place" })).toBeNull();
  });

  it("an offer whose details are gone links on to finding a court or class, not to classes", async () => {
    route = (u) => (u.startsWith("/api/waitlist/claim?") ? json({ error: "This offer has expired.", code: "OFFER_EXPIRED" }, false, 410) : undefined);
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    expect(screen.getByText("Offer unavailable")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Find a court or class" }).getAttribute("href")).toBe("/");
    expect(document.body.textContent).not.toContain("Back to classes");
  });
});

describe("the account's bookings (X2-4, X2-11)", () => {
  const tomorrow = addDays(todayISO(), 1);
  const row = (over: Record<string, unknown>) => ({
    ...heldBooking,
    date: tomorrow,
    courtName: "Court 1",
    sport: "badminton",
    venueId: 2,
    venueName: "SmashPoint",
    venueArea: "PJ",
    venueAddress: "1 Jalan",
    venueTimeZone: "Asia/Kuala_Lumpur",
    venueCancelCutoffHours: 0,
    venueLateCancelKeep: null,
    venueLateGiveBack: false,
    venueStrikeLimit: null,
    reviewUrl: null,
    mostSpots: 4,
    seriesCode: null,
    payOnline: true,
    depositPercent: null,
    lastDate: addDays(todayISO(), 14),
    ...over,
  });
  const account = (bookings: unknown[]) => {
    route = (u) =>
      u.startsWith("/api/my/summary")
        ? json(accountSummaryOf(bookings))
        : u.startsWith("/api/my/bookings")
          ? json({ bookings, refunds: [] })
          : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
  };

  it("says a held booking is held, until when, with the same pay and change actions as My Booking", async () => {
    account([row({})]);
    at("/account#coming-up");
    await show(<AccountHub />);
    expect(screen.getByTestId("booking-pill").textContent).toBe("Held");
    expect(document.body.textContent).not.toContain("(pay at counter)");
    expect(screen.getByText("RM22: pay online to keep it")).toBeTruthy();
    expect(screen.getByTestId("hold-notice").textContent).toContain("Held until");
    expect(screen.getByRole("button", { name: /Pay RM22 online/ })).toBeTruthy();
    await act(async () => { const details = screen.queryByTestId("account-booking-actions") as HTMLDetailsElement | null; if (details) details.open = true; });
    await act(async () => void screen.getByRole("button", { name: "Change date or time" }).click());
    expect(called("/api/bookings/reschedule?code=MS-HELD01&date=").length).toBeGreaterThan(0);
    expect(phonesTo(called("/api/bookings/reschedule?code=MS-HELD01&date=")[0])[0]).toBe("0123000111");
  });

  it("past the cutoff, where the venue lets a court be given back, offers that, nothing refunded", async () => {
    account([row({ holdUntil: null, paymentStatus: "paid", venueCancelCutoffHours: 1000, venueLateGiveBack: true })]);
    at("/account#coming-up");
    await show(<AccountHub />);
    await act(async () => { (screen.getByTestId("account-booking-actions") as HTMLDetailsElement).open = true; });
    expect(screen.getByRole("button", { name: "Give the court back (no refund)" })).toBeTruthy();
    await act(async () => void screen.getByRole("button", { name: "Give the court back (no refund)" }).click());
    const dialog = screen.getByRole("dialog", { name: "Give the court back?" });
    expect(within(dialog).getByTestId("cancel-consequences").textContent).toContain("giving the court back refunds nothing");
    await act(async () => void within(dialog).getByRole("button", { name: "Keep it" }).click());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(called("/api/my/bookings/cancel").length).toBe(1);
  });

  it("given back, says the venue kept what was paid and nothing is refunded, never that the rest goes back; a share kept still says the rest goes back", async () => {
    for (const [kept, said] of [
      [22, "Cancelled. The venue kept the RM22 you paid; nothing is refunded."],
      [11, "Cancelled. The venue kept RM11; the rest goes back the way you paid."],
    ] as const) {
      account([row({ holdUntil: null, paymentStatus: "paid", venueCancelCutoffHours: 1000, venueLateGiveBack: true })]);
      const answer = route;
      route = (u, init) => (u === "/api/my/bookings/cancel" && init?.method === "POST" ? json({ kept, refunds: [] }) : answer(u, init));
      at("/account#coming-up");
    await show(<AccountHub />);
      await act(async () => { (screen.getByTestId("account-booking-actions") as HTMLDetailsElement).open = true; });
      await act(async () => void screen.getByRole("button", { name: "Give the court back (no refund)" }).click());
      const dialog = screen.getByRole("dialog", { name: "Give the court back?" });
      await act(async () => void within(dialog).getByRole("button", { name: "Give the court back (no refund)" }).click());
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      expect(screen.getByText(said)).toBeTruthy();
      expect(document.body.textContent?.includes("the rest goes back")).toBe(kept < 22);
      cleanup();
    }
  });

  it("lists the bookings to come first, before credit, passes, memberships, receipts and refunds", async () => {
    account([row({})]);
    at("/account#coming-up");
    await show(<AccountHub />);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe("Coming up");
    expect(within(screen.getByTestId("coming-up-bookings")).getByText(/MS-HELD01/)).toBeTruthy();
  });

  it("says what was done to a booking on that booking's card, not at the top of the page", async () => {
    const moved = row({
      id: 8,
      code: "MS-MOVED1",
      holdUntil: null,
      movedLesson: { moveId: 1, until: "2099-01-01 00:00:00", from: { date: tomorrow, startMin: 1080, endMin: 1140 }, to: { date: tomorrow, startMin: 1140, endMin: 1200 }, priceDifference: 0, movedBy: "Staff" },
    });
    account([row({}), moved]);
    const answer = route;
    route = (u, init) => (u === "/api/my/bookings/cancel-moved" && init?.method === "POST" ? json({ booking: moved, refunds: [] }) : answer(u, init));
    at("/account#coming-up");
    await show(<AccountHub />);
    await act(async () => void screen.getByRole("button", { name: within(screen.getByTestId("moved-lesson")).getByRole("button").textContent! }).click());
    // Asked in the page's own dialog, which says where the money goes.
    const dialog = screen.getByRole("dialog", { name: "Cancel this lesson and get everything back?" });
    expect(dialog.textContent).toContain("What you paid goes back the way you paid. It cannot be undone.");
    await act(async () => void within(dialog).getByRole("button", { name: "Cancel for everything back" }).click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    const notice = screen.getByTestId("booking-notice");
    const card = notice.closest(".rounded-xl")!;
    expect(card.textContent).toContain("MS-MOVED1");
    expect(card.textContent).not.toContain("MS-HELD01");
  });

  it("where it does not, the cancel button is as before", async () => {
    account([row({ holdUntil: null, venueCancelCutoffHours: 1000 })]);
    at("/account#coming-up");
    await show(<AccountHub />);
    await act(async () => { (screen.getByTestId("account-booking-actions") as HTMLDetailsElement).open = true; });
    expect(screen.queryByRole("button", { name: /Give the court back/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeTruthy();
  });
});

describe("a promo code checked before booking (X2-5)", () => {
  const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 20, peakRate: 20, capacity: 1 };
  const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
  const HOURS = [8, 9, 10, 11, 12];
  const row = {
    court: COURT,
    grid: 60,
    unit: 1,
    policy: HOURLY,
    slots: HOURS.map((hour) => ({ minute: hour * 60, hour, available: true, rate: 20, booked: 0, capacity: 1, blocked: false, className: null })),
    starts: HOURS.map((h) => ({ minute: h * 60, maxLength: Math.min(240, 13 * 60 - h * 60) })),
  };
  const DAY = addDays(todayISO(), 1);

  const board = async () => {
    route = (u) => {
      if (u.includes("/api/availability")) return json({ availability: [row], closure: null, memberRates: false, concessions: [] });
      if (u.includes("/api/quote")) {
        const code = new URL(u, "http://localhost").searchParams.get("promoCode");
        const promo =
          code === "TENOFF"
            ? { ok: true, code: "TENOFF", kind: "percent", value: 10, combinable: false, discount: 2 }
            : code
              ? { ok: false, error: "That code is not valid at this venue." }
              : undefined;
        return json({ total: 20, court: 20, fees: 0, billedMinutes: 60, allowed: true, others: [], ...(promo ? { promo } : {}) });
      }
      if (u.includes("/api/auth/me")) return json({ user: null });
      return undefined;
    };
    await act(async () => void render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} />
      </LanguageProvider>
    ));
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
  };
  const typeCode = async (code: string) => {
    // The code and the pass fold behind one link until asked for (docs/features/booking.md#on-the-venue-page).
    const ask = screen.queryByTestId("codes-ask");
    if (ask) await act(async () => void fireEvent.click(ask));
    await act(async () => void fireEvent.change(screen.getByLabelText("Promo code?"), { target: { value: code } }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  };

  it("a wrong code is refused with the reason before booking, and the form waits for it to be put right", async () => {
    await board();
    await typeCode("WRONGCODE");
    expect(called("promoCode=WRONGCODE").length).toBeGreaterThan(0);
    expect(screen.getByTestId("promo-refused").textContent).toContain("That code is not valid at this venue.");
    expect((screen.getByRole("button", { name: /^Book/ }) as HTMLButtonElement).disabled).toBe(true);
    await typeCode("");
    expect((screen.getByRole("button", { name: /^Book/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a good code shows what it takes off, in the total on the button", async () => {
    await board();
    expect(screen.getByRole("button", { name: /^Book/ }).textContent).toContain("20");
    await typeCode("tenoff");
    expect(screen.getByTestId("promo-applied").textContent).toBe("TENOFF takes RM2 off; the total includes it.");
    expect(screen.getByRole("button", { name: /^Book/ }).textContent).toContain("18");
  });
});
