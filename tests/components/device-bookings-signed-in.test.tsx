// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: () => {}, refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { myBookingStartOf } from "../helpers/my-booking-start";
import { forgetSignedInUser } from "../../src/components/signed-in";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * VP1 of the journey walk of 19 December 2026 (B302, S71): a guest books with only a phone number, then makes an account in
 * the same browser. Signed in, My Booking still lists what this device holds by each booking's own link and the account
 * does not, said as such, each opening by its own link, and offers to add it to the account by that link (sent in the
 * request's body only); added, it is the account's and leaves that list. Opened by its link while signed in, a booking not
 * on the account offers the same.
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });
type Route = (url: string, init?: { method?: string; body?: string; headers?: unknown }) => unknown;
let route: Route = () => undefined;

beforeEach(() => {
  route = () => undefined;
  window.localStorage.clear();
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => route(String(url), init) ?? json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  forgetSignedInUser();
});

const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await tick();
};
const claims = () =>
  fetchMock.mock.calls
    .filter(([u, init]) => String(u) === "/api/bookings/claim" && (init as RequestInit | undefined)?.method === "POST")
    .map(([, init]) => ({ body: JSON.parse(String((init as RequestInit).body)), headers: new Headers((init as RequestInit).headers) }));

const soon = addDays(todayISO("Asia/Kuala_Lumpur"), 3);
const booking = {
  id: 7,
  code: "MS-GUEST1",
  courtId: 3,
  classId: null,
  date: soon,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Aina",
  phone: "0123000111",
  email: null,
  status: "confirmed",
  paymentStatus: "unpaid",
  totalPrice: 25,
  sharesPaid: 0,
  holdUntil: null,
  checkInToken: null,
  players: 1,
};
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

describe("signed in on the phone a guest booked on (VP1, S71)", () => {
  it("lists what the device holds and the account does not, by its own link, and adds it to the account by that link", async () => {
    window.history.replaceState(null, "", "/my-booking");
    window.localStorage.setItem(
      "mysenam.bookings",
      JSON.stringify([
        { code: "MS-GUEST1", date: soon, link: "/my-booking?code=MS-GUEST1&t=abc.def", venue: "SmashPoint" },
        { code: "MS-HAVE01", date: soon, link: "/my-booking?code=MS-HAVE01&t=ghi.jkl", venue: "SmashPoint" },
      ])
    );
    let onAccount = [listed({ id: 9, code: "MS-HAVE01" })];
    route = (u, init) => {
      if (u === "/api/bookings/claim" && init?.method === "POST") {
        onAccount = [...onAccount, listed({})];
        return json({ ok: true, code: "MS-GUEST1" });
      }
      if (u === "/api/my/bookings") return json({ bookings: onAccount });
      return undefined;
    };
    await show(<MyBookingClient start={myBookingStartOf({ mine: onAccount })} />);
    const list = screen.getByTestId("device-bookings-signed-in");
    expect(within(list).getByText("On this phone, not on your account")).toBeTruthy();
    // Only the one the account does not hold, opening by its own link.
    expect(within(list).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/my-booking?code=MS-GUEST1&t=abc.def"]);
    expect(within(list).getByText("MS-GUEST1")).toBeTruthy();

    await act(async () => void within(list).getByRole("button", { name: "Add to my account" }).click());
    await tick();
    // Proved by the link the device holds, in the body only, never a header.
    expect(claims()).toHaveLength(1);
    expect(claims()[0].body).toEqual({ code: "MS-GUEST1", token: "abc.def" });
    expect(claims()[0].headers.get("X-Booking-Link")).toBeNull();
    // On the account now: listed with its bookings, and no longer as only on this phone.
    expect(screen.getByTestId("my-booking-MS-GUEST1")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Added to your account.");
    expect(screen.queryAllByRole("link").map((a) => a.getAttribute("href"))).not.toContain("/my-booking?code=MS-GUEST1&t=abc.def");
  });

  it("says nothing is coming up only when the device holds nothing either, and a refusal in plain words", async () => {
    window.history.replaceState(null, "", "/my-booking");
    window.localStorage.setItem("mysenam.bookings", JSON.stringify([{ code: "MS-GUEST1", date: soon, link: "/my-booking?code=MS-GUEST1&t=abc.def" }]));
    route = (u, init) => (u === "/api/bookings/claim" && init?.method === "POST" ? json({ code: "BOOKING_CLAIM_REFUSED", error: "no" }, false, 404) : undefined);
    await show(<MyBookingClient start={myBookingStartOf({ mine: [] })} />);
    expect(screen.queryByText(/No upcoming bookings/)).toBeNull();
    await act(async () => void screen.getByRole("button", { name: "Add to my account" }).click());
    await tick();
    expect(screen.getByRole("alert").textContent).toBe("This booking can't be added to your account. Open its link, or ask the venue.");
  });

  it("opened by its own link and not on the account, offers to add it by that link", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-GUEST1&t=abc.def");
    const found = {
      booking,
      court: { id: 3, name: "Court 1", unmanned: false },
      venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" },
      payOnline: false,
      depositPercent: null,
    };
    let onAccount: ReturnType<typeof listed>[] = [];
    route = (u, init) => {
      if (u === "/api/bookings/claim" && init?.method === "POST") {
        onAccount = [listed({})];
        return json({ ok: true, code: "MS-GUEST1" });
      }
      if (u === "/api/my/bookings") return json({ bookings: onAccount });
      return undefined;
    };
    await show(<MyBookingClient start={myBookingStartOf({ mine: [], code: "MS-GUEST1", found })} />);
    await act(async () => void within(screen.getByTestId("add-to-account")).getByRole("button", { name: "Add to my account" }).click());
    await tick();
    expect(claims()[0].body).toEqual({ code: "MS-GUEST1", token: "abc.def" });
    expect(screen.queryByTestId("add-to-account")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Added to your account.");
  });
});
