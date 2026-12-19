// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: () => {}, refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import AccountHub from "../../src/app/account/AccountHub";
import { myBookingStartOf } from "../helpers/my-booking-start";
import { accountSummaryOf } from "../helpers/account-summary";
import { forgetSignedInUser } from "../../src/components/signed-in";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * What My Booking and the account's cards offer, and when: a cancellation the venue's terms refuse is said as refused, with
 * the venue's number, never asked as a confirm promising a refund; a booking that has started or ended offers no change of
 * time or cancel; an unpaid booking's payment comes first; Back from a booking opened from the list returns to the list; and
 * signing in comes back to the booking being looked at.
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });
type Route = (url: string, init?: { method?: string; body?: string }) => unknown;
let route: Route = () => undefined;

beforeEach(() => {
  route = () => undefined;
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => route(String(url), init) ?? json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
  forgetSignedInUser();
});

const at = (path: string) => window.history.replaceState(null, "", path);
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await tick();
};
const posts = (address: string) =>
  fetchMock.mock.calls.filter(([u, init]) => String(u) === address && (init as RequestInit | undefined)?.method === "POST").map(([, init]) => JSON.parse(String((init as RequestInit).body)));

const tomorrow = addDays(todayISO("Asia/Kuala_Lumpur"), 1);
const booking = {
  id: 7,
  code: "MS-LATE01",
  courtId: 3,
  classId: null,
  date: tomorrow,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Bala",
  phone: "0123000111",
  email: null,
  status: "confirmed",
  paymentStatus: "paid",
  totalPrice: 22,
  sharesPaid: 0,
  holdUntil: null,
  checkInToken: null,
  players: 1,
};
const CONTACT = { phone: "03-1234 5678", whatsapp: null };
const found = {
  booking,
  court: { id: 3, name: "Court 1", unmanned: false },
  // A 48-hour cutoff and late cancelling off: tomorrow is past it.
  venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 48, lateCancelKeep: null, lateGiveBack: false, timeZone: "Asia/Kuala_Lumpur", contact: CONTACT },
  payOnline: true,
  depositPercent: null,
};
const REFUSED = {
  error: "Bookings can only be cancelled at least 48 hours before they start. Please call the venue.",
  code: "CANCEL_CUTOFF",
  vars: { n: 48 },
};

describe("cancelling a booking the cancellation would refuse", () => {
  it("says why, with the venue's number, instead of a dialog promising a refund; nothing is cancelled", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    route = (u, init) => (u === "/api/bookings/cancel" && init?.method === "POST" ? json(REFUSED, false, 409) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found })} />);
    await act(async () => void screen.getByRole("button", { name: "Cancel booking" }).click());
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    const refused = screen.getByTestId("cancel-refused");
    expect(refused.getAttribute("role")).toBe("alert");
    expect(refused.textContent).toContain(REFUSED.error);
    expect(within(refused).getByTestId("venue-contact").textContent).toContain("03-1234 5678");
    // Only the preview was asked: the cancellation itself was never sent.
    expect(posts("/api/bookings/cancel")).toEqual([{ code: "MS-LATE01", phone: "0123000111", token: "abc.def", preview: true }]);
    // The refused button is not offered again to be refused again.
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
  });

  it("in the reader's language, by the refusal's code", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    route = (u, init) => (u === "/api/bookings/cancel" && init?.method === "POST" ? json(REFUSED, false, 409) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found })} />, "ms");
    await act(async () => void screen.getByRole("button", { name: "Batalkan tempahan" }).click());
    await tick();
    expect(screen.getByTestId("cancel-refused").textContent).toContain("Tempahan hanya boleh dibatalkan sekurang-kurangnya 48 jam sebelum bermula.");
  });

  it("on the account's card, said on that card, with no dialog", async () => {
    const row = {
      ...booking,
      courtName: "Court 1",
      sport: "badminton",
      venueId: 2,
      venueName: "SmashPoint",
      venueArea: "PJ",
      venueAddress: "1 Jalan",
      venueTimeZone: "Asia/Kuala_Lumpur",
      venueCancelCutoffHours: 48,
      venueLateCancelKeep: null,
      venueLateGiveBack: false,
      venueStrikeLimit: null,
      venueContact: CONTACT,
      reviewUrl: null,
      mostSpots: 4,
      seriesCode: null,
      payOnline: true,
      depositPercent: null,
      lastDate: addDays(todayISO(), 14),
    };
    route = (u, init) =>
      u === "/api/my/bookings/cancel" && init?.method === "POST"
        ? json(REFUSED, false, 409)
        : u.startsWith("/api/my/summary")
          ? json(accountSummaryOf([row]))
          : u.startsWith("/api/my/bookings")
            ? json({ bookings: [row], refunds: [] })
            : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
    at("/account#coming-up");
    await show(<AccountHub />);
    await act(async () => { (screen.getByTestId("account-booking-actions") as HTMLDetailsElement).open = true; });
    await act(async () => void screen.getByRole("button", { name: "Cancel booking" }).click());
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    const card = screen.getByTestId("booking-card-MS-LATE01");
    expect(within(card).getByTestId("booking-notice").textContent).toBe(REFUSED.error);
    expect(within(card).getByTestId("venue-contact").textContent).toContain("03-1234 5678");
    expect(posts("/api/my/bookings/cancel")).toEqual([{ bookingId: 7, preview: true }]);
  });
});

describe("a booking that has started or ended", () => {
  const playing = { ...found, venue: { ...found.venue, cancelCutoffHours: 0 }, booking: { ...booking, date: "2030-05-01" } };

  it("once started, offers no change of time and no cancel, and says why", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Half an hour into it, in the venue's time.
    vi.setSystemTime(new Date("2030-05-01T18:30:00+08:00"));
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: playing })} />);
    expect(screen.queryByRole("button", { name: "Change date or time" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
    expect(screen.getByTestId("booking-started").textContent).toContain("can no longer be changed or cancelled");
    // Not over yet: nothing to book again from.
    expect(screen.queryByRole("button", { name: "Book again" })).toBeNull();
  });

  it("over (opened from the history list), offers Book again, and neither change nor cancel", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-05-02T09:00:00+08:00"));
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: playing })} />);
    expect(screen.queryByRole("button", { name: "Change date or time" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
    expect(screen.queryByTestId("booking-started")).toBeNull();
    expect(screen.getByRole("button", { name: "Book again" })).toBeTruthy();
  });

  it("still to come, offers change and cancel, and no Book again", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: { ...found, venue: { ...found.venue, cancelCutoffHours: 0 } } })} />);
    expect(screen.getByRole("button", { name: "Change date or time" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Book again" })).toBeNull();
  });

  it("checked in before it starts, offers no change of time and no cancel, both refused after arrival, and says why", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    const inAlready = { ...found, venue: { ...found.venue, cancelCutoffHours: 0 }, booking: { ...booking, checkedInAt: "2030-05-01 17:40:00" } };
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: inAlready })} />);
    expect(screen.queryByRole("button", { name: "Change date or time" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
    expect(screen.getByTestId("booking-arrived").textContent).toContain("You have checked in");
    expect(screen.queryByTestId("booking-started")).toBeNull();
  });

  it("cancelled, offers Book again", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: { ...found, booking: { ...booking, status: "cancelled" } } })} />);
    expect(screen.getByRole("button", { name: "Book again" })).toBeTruthy();
  });
});

describe("an unpaid booking the customer can pay online", () => {
  it("shows paying first, under the hold notice, before the details, arrival and help", async () => {
    const held = { ...booking, paymentStatus: "unpaid", holdUntil: "2099-05-01 10:45:00", date: addDays(todayISO(), 1) };
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found: { ...found, booking: held } })} />);
    const pay = screen.getByRole("button", { name: /Pay RM22 online/ });
    const hold = screen.getByTestId("hold-notice");
    const venueRow = screen.getByText("Venue");
    const help = screen.getByTestId("booking-help");
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(hold, pay)).toBe(true);
    expect(follows(pay, venueRow)).toBe(true);
    expect(follows(pay, help)).toBe(true);
  });
});

describe("Back from a booking opened from the account's list", () => {
  const listed = (over: Record<string, unknown>) => ({
    ...booking,
    courtName: "Court 1",
    sport: "badminton",
    venueId: 2,
    venueName: "SmashPoint",
    venueArea: "PJ",
    venueAddress: "1 Jalan",
    venueTimeZone: "Asia/Kuala_Lumpur",
    ...over,
  });

  it("the browser's Back returns to the list, and Forward opens the booking again; the phone is never in the history", async () => {
    at("/my-booking");
    const soon = listed({ id: 1, code: "MS-SOON01", phone: "0199999999" });
    route = (u) =>
      u.startsWith("/api/bookings?code=MS-SOON01")
        ? json({ ...found, booking: { ...booking, code: "MS-SOON01", phone: "0199999999" }, link: "/my-booking?code=MS-SOON01&t=abc.def" })
        : undefined;
    await show(<MyBookingClient start={myBookingStartOf({ mine: [soon] })} />);
    const before = window.history.length;
    await act(async () => void screen.getByTestId("my-booking-MS-SOON01").click());
    await tick();
    expect(window.location.pathname + window.location.search).toBe("/my-booking?code=MS-SOON01&t=abc.def");
    // A step of its own, holding the code only.
    expect(window.history.length).toBe(before + 1);
    expect(JSON.stringify(window.history.state)).not.toContain("0199999999");
    expect(screen.queryByTestId("my-bookings")).toBeNull();

    await act(async () => void window.history.back());
    await tick();
    expect(window.location.pathname + window.location.search).toBe("/my-booking");
    expect(screen.getByTestId("my-bookings")).toBeTruthy();

    await act(async () => void window.history.forward());
    await tick();
    expect(screen.queryByTestId("my-bookings")).toBeNull();
    expect(fetchMock.mock.calls.filter(([u]) => String(u) === "/api/bookings?code=MS-SOON01")).toHaveLength(2);
  });

  it("the page's own way back returns along the history too, leaving no booking to go Forward into by mistake twice", async () => {
    at("/my-booking");
    const soon = listed({ id: 1, code: "MS-SOON01" });
    route = (u) => (u.startsWith("/api/bookings?code=MS-SOON01") ? json({ ...found, booking: { ...booking, code: "MS-SOON01" }, link: "/my-booking?code=MS-SOON01&t=abc.def" }) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ mine: [soon] })} />);
    const before = window.history.length;
    await act(async () => void screen.getByTestId("my-booking-MS-SOON01").click());
    await tick();
    await act(async () => void screen.getByRole("button", { name: /All my bookings/ }).click());
    await tick();
    expect(screen.getByTestId("my-bookings")).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe("/my-booking");
    // Back along the history, not a new step on top of it.
    expect(window.history.length).toBe(before + 1);
    expect(window.history.state).toBeNull();
  });
});

describe("signing in from My Booking", () => {
  it("comes back to the booking being looked at, by its own link", async () => {
    at("/my-booking?code=MS-LATE01&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-LATE01", found })} />);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/my-booking?code=MS-LATE01&t=abc.def")}`);
  });
});
