// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";

vi.mock("next/navigation", () => ({ usePathname: () => "/venue/1", useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));

// Leaflet does not run in jsdom: a stand-in that counts its loading and the tile layers it is asked for.
const leaflet = vi.hoisted(() => ({ loaded: 0, tiles: [] as string[] }));
vi.mock("leaflet", () => {
  leaflet.loaded++;
  const map = { setView: () => map, on: () => map, remove: () => {}, fitBounds: () => map };
  const layer = { addTo: () => layer, remove: () => {}, on: () => layer, setLatLng: () => layer, getLatLng: () => ({ lat: 0, lng: 0 }) };
  return {
    default: {
      map: () => map,
      tileLayer: (url: string) => (leaflet.tiles.push(url), layer),
      divIcon: () => ({}),
      marker: () => layer,
      circleMarker: () => layer,
      latLngBounds: () => ({}),
    },
  };
});

import AccountHub from "../../src/app/account/AccountHub";
import AuthNav from "../../src/components/AuthNav";
import BookingBoard from "../../src/components/BookingBoard";
import CoachBooking from "../../src/components/CoachBooking";
import ClassesPage from "../../src/app/classes/page";
import { addDays, todayISO } from "../../src/lib/time";
import { LanguageProvider } from "../../src/components/Language";
import { forgetStaffRole, rememberStaffRole, useStaffRole } from "../../src/components/admin/useStaffRole";
import { accountSummaryOf } from "../helpers/account-summary";
import { buildAgenda, ME } from "../../src/lib/agenda";
import PinMap from "../../src/components/PinMap";
import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { myBookingStartOf } from "../helpers/my-booking-start";
import { ApprovalsReview, RevocationFlags } from "../../src/components/admin/ApprovalsPanel";
import { forgetSignedInUser, signedInUser } from "../../src/components/signed-in";

/** One game tomorrow on the account's agenda, as the summary carries it. */
const oneItemAgenda = () =>
  buildAgenda([
    { key: "game-1", kind: "game", event: null, classTitle: null, coachName: null, court: "Court 1", venueName: "Arena", sport: "badminton", date: addDays(todayISO(), 1), startMin: 600, endMin: 660, zone: "Asia/Kuala_Lumpur", people: [ME], link: "/games?game=1", bookingId: 1, hosting: false },
  ]);

/**
 * Requests a page made on loading that it did not need (mobile audit, 25
 * November 2026): on mobile data each costs a round trip of hundreds of
 * milliseconds.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetStaffRole();
  forgetSignedInUser();
});

describe("on loading a page", () => {
  it("asks who is signed in once, though the header shows the chip twice (wide screen and phone)", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ user: { id: 7, name: "Aina Rahman" } }), text: async () => JSON.stringify({ user: { id: 7, name: "Aina Rahman" } }) }));
    vi.stubGlobal("fetch", fetcher);
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <AuthNav />
        </LanguageProvider>
      )
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("link", { name: /Aina/ })).toHaveLength(2);
  });

  it("does not ask the dashboard's sign-in again for a screen that wants the staff member's role", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 3, role: "desk" });
    const seen: unknown[] = [];
    function Role() {
      const who = useStaffRole();
      useEffect(() => void seen.push(who), [who]);
      return null;
    }
    await act(async () => void render(<Role />));
    expect(seen.at(-1)).toEqual({ id: 3, role: "desk" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("opening the booking form", () => {
  const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
  const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 60, lengths: null, defaultLength: 60, noticeMinutes: 0 };
  const availability = [
    { court: COURT, grid: 60, unit: 1, policy: POLICY, starts: [{ minute: 480, maxLength: 60 }], slots: [{ minute: 480, hour: 8, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null }] },
  ];
  /** When each request started and ended, by path. */
  async function open(user: unknown) {
    const log: { path: string; at: number; done?: number }[] = [];
    let clock = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const entry: { path: string; at: number; done?: number } = { path: String(url).split("?")[0], at: clock++ };
        log.push(entry);
        await new Promise((r) => setTimeout(r, 5));
        entry.done = clock++;
        const body = String(url).includes("/api/availability")
          ? { availability, closure: null, memberRates: false }
          : String(url).includes("/api/auth/me")
            ? { user }
            : String(url).includes("/api/quote")
              ? { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }
              : String(url).includes("/api/my/passes")
                ? { passes: [] }
                : String(url).includes("/api/my/wallet")
                  ? { balance: 0 }
                  : String(url).includes("/api/my/people")
                    ? { people: [] }
                    : String(url).includes("/api/my/accounts")
                      ? { accounts: [] }
                      : {};
        return { ok: true, status: 200, json: async () => body };
      })
    );
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    await act(async () => void fireEvent.click(within(screen.getByRole("table")).getAllByRole("button")[0], { detail: 1 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    return log;
  }

  it("asks a guest's nothing about passes or credit, which only an account has", async () => {
    const log = await open(null);
    expect(log.map((e) => e.path)).toContain("/api/auth/me");
    expect(log.map((e) => e.path)).not.toContain("/api/my/passes");
    expect(log.map((e) => e.path)).not.toContain("/api/my/wallet");
  });

  it("asks an account's credit and passes together, not one after the other", async () => {
    const log = await open({ id: 7, name: "Aina Rahman", phone: "0123456789", email: "aina@example.my" });
    const wallet = log.find((e) => e.path === "/api/my/wallet")!;
    const passes = log.find((e) => e.path === "/api/my/passes")!;
    expect(wallet && passes).toBeTruthy();
    // The second started before the first had finished.
    expect(Math.max(wallet.at, passes.at)).toBeLessThan(Math.min(wallet.done!, passes.done!));
  });
});

describe("the account page and a venue's page, on loading (SYS-P3, FAM-15)", () => {
  /** Each request by path, when it started and ended. */
  function logged(answer: (path: string) => unknown) {
    const log: { path: string; at: number; done?: number }[] = [];
    let clock = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const entry: { path: string; at: number; done?: number } = { path: String(url).split("?")[0], at: clock++ };
        log.push(entry);
        await new Promise((r) => setTimeout(r, 5));
        entry.done = clock++;
        const body = answer(entry.path) ?? {};
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    return log;
  }

  it("the account asks who is signed in once, uses its server summary, and does not fetch unopened views", async () => {
    const empty = { passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [], sessions: [], copies: [], attendance: [] };
    const log = logged((path) => (path === "/api/auth/me" ? { user: { id: 7, name: "Aina Rahman" } } : empty));
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <AccountHub initial={accountSummaryOf([], { user: { id: 7, name: "Aina Rahman" }, agenda: oneItemAgenda() })} />
        </LanguageProvider>
      )
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(screen.getByTestId("account-overview")).toBeTruthy();
    expect(screen.queryByTestId("agenda")).toBeNull();
    const paths = log.map((e) => e.path);
    expect(paths.filter((p) => p === "/api/auth/me")).toHaveLength(1);
    expect(paths).not.toContain("/api/my/summary");
    expect(paths).not.toContain("/api/my/bookings");
    // The agenda comes in the summary (PLY-13): no request of its own.
    expect(paths.filter((p) => p.includes("agenda"))).toEqual([]);
    // Unopened account views must not issue their detail requests.
    expect(paths).not.toContain("/api/my/wallet");
    expect(paths).not.toContain("/api/my/people");
    expect(paths).not.toContain("/api/my/favourites?detail=1");
    expect(paths).not.toContain("/api/my/family");
    expect(paths).not.toContain("/api/my/waitlist");
    expect(paths).not.toContain("/api/my/makeups");
  });

  it("a venue's page asks who is signed in once, the header's, before the booking form is opened", async () => {
    const log = logged((path) => (path === "/api/auth/me" ? { user: null } : path === "/api/availability" ? { availability: [], closure: null, memberRates: false } : undefined));
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <AuthNav />
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(log.filter((e) => e.path === "/api/auth/me")).toHaveLength(1);
  });
});

describe("the forms that book, opened under the header (B133)", () => {
  const ME = { id: 7, name: "Aina Rahman", phone: "0123456789", email: "aina@example.my" };
  const DAY = addDays(todayISO(), 1);
  const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
  const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 60, lengths: null, defaultLength: 60, noticeMinutes: 0 };
  const availability = [
    { court: COURT, grid: 60, unit: 1, policy: POLICY, starts: [{ minute: 480, maxLength: 60 }], slots: [{ minute: 480, hour: 8, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null }] },
  ];
  const CLASS = { id: 77, venueId: 1, venueName: "Arena", venueArea: "Cheras", courtId: 3, name: "Morning Spin", instructor: "Ravi", sport: "gym", date: DAY, startHour: 9, endHour: 10, startMin: 540, endMin: 600, capacity: 10, enrolled: 4, price: 20, who: "anyone", seriesCode: null };
  let asked: string[];
  beforeEach(() => {
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const u = String(url);
        asked.push(u.split("?")[0]);
        await new Promise((r) => setTimeout(r, 5));
        const body = u.includes("/api/auth/me")
          ? { user: ME }
          : u.includes("/api/availability")
            ? { availability, closure: null, memberRates: false }
            : u.includes("/api/quote")
              ? { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }
              : u.includes("/api/classes")
                ? { classes: [CLASS] }
                : u.includes("/api/coaching/slots")
                  ? { starts: [{ minute: 600, maxLength: 120 }], policy: { lengths: [60], minLength: 60, maxLength: 120, lengthStep: 30, defaultLength: 60 } }
                  : { people: [], accounts: [], passes: [], balance: 0, coaches: [], sports: [], areas: [] };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
  });
  const settle = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  const whoAsks = () => asked.filter((p) => p === "/api/auth/me");

  it("the booking sheet takes the header's answer rather than asking again", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} />
        </LanguageProvider>
      )
    );
    await settle();
    await act(async () => void fireEvent.click(within(screen.getByRole("table")).getAllByRole("button")[0], { detail: 1 }));
    await settle(300);
    expect(screen.getByRole("form", { name: "Your booking" })).toBeTruthy();
    expect(whoAsks()).toHaveLength(1);
  });

  it("the classes page's enrolment form takes the header's answer rather than asking again", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <ClassesPage />
        </LanguageProvider>
      )
    );
    await settle();
    await act(async () => screen.getByRole("button", { name: /Enrol/ }).click());
    await settle();
    expect(screen.getByRole("dialog", { name: "Morning Spin" })).toBeTruthy();
    expect(whoAsks()).toHaveLength(1);
  });

  it("the coach booking form takes the header's answer rather than asking again", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <CoachBooking venueId={3} venueName="Court House" coach={{ id: 7, name: "Ben Tan", sports: ["tennis"] }} dates={["2026-11-02"]} payOnline={false} timeZone="Asia/Kuala_Lumpur" />
        </LanguageProvider>
      )
    );
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "10:00 AM" })));
    await settle();
    // Signed in with a name and a phone: the form books as the account, which it learned from the header's answer.
    expect(screen.getByTestId("booking-as")).toBeTruthy();
    expect(whoAsks()).toHaveLength(1);
  });
});

describe("requests that can wait or go (B98)", () => {
  /** Each request's address, as asked. */
  function asked(answer: (url: string) => unknown = () => undefined) {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        await new Promise((r) => setTimeout(r, 2));
        const given = answer(String(url)) ?? {};
        // [status, body] for a refusal.
        const [status, body] = Array.isArray(given) ? (given as [number, unknown]) : [200, given];
        return { ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    return urls;
  }
  const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

  it("a venue's map loads Leaflet and its tiles only once it comes near the screen, not on arrival far below the grid", async () => {
    let watched: { callback: IntersectionObserverCallback; margin?: string } | null = null;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          watched = { callback, margin: options?.rootMargin };
        }
        observe() {}
        disconnect() {}
        unobserve() {}
        takeRecords() {
          return [];
        }
      }
    );
    const before = { loaded: leaflet.loaded, tiles: leaflet.tiles.length };
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} height={180} />));
    await settle();
    expect(leaflet.loaded).toBe(before.loaded);
    expect(leaflet.tiles).toHaveLength(before.tiles);
    expect(screen.getByTestId("pin-map").dataset.state).toBe("waiting");
    // Within a screen of being seen: loaded, with OpenStreetMap's tiles, once.
    expect(watched!.margin).toMatch(/^\d+px 0px$/);
    await act(async () => watched!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await settle();
    expect(leaflet.tiles).toHaveLength(before.tiles + 1);
    expect(leaflet.tiles.at(-1)).toContain("tile.openstreetmap.org");
    expect(screen.getByTestId("pin-map").dataset.state).toBe("shown");
    expect(screen.getByTestId("map-credit").getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
  });

  it("My Booking from a link, signed out, is drawn with its booking and asks nothing itself: only the header asks who is signed in", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-ABC123&t=abc.def");
    const urls = asked((u) => (u.startsWith("/api/auth/me") ? { user: null } : u.startsWith("/api/bookings?") ? [404, { error: "Booking not found" }] : undefined));
    const booking = { id: 1, code: "MS-ABC123", courtId: 3, classId: null, date: "2030-05-01", startHour: 18, endHour: 19, name: "Aina", phone: "0123000111", status: "confirmed", paymentStatus: "paid", totalPrice: 20, checkInToken: null, players: 1 };
    const found = { booking, court: { id: 3, name: "Court 1", unmanned: false }, venue: { name: "Arena", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" }, payOnline: false };
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <MyBookingClient start={myBookingStartOf({ code: "MS-ABC123", found })} />
        </LanguageProvider>
      )
    );
    await settle();
    expect(screen.getByText("MS-ABC123")).toBeTruthy();
    expect(urls.filter((u) => u.startsWith("/api/auth/me"))).toHaveLength(1);
    expect(urls.filter((u) => u.startsWith("/api/my/bookings"))).toEqual([]);
    // The booking the link names came with the page (B98): not looked up again.
    expect(urls.filter((u) => u.startsWith("/api/bookings?"))).toEqual([]);
    window.history.replaceState(null, "", "/");
  });

  it("My Booking signed in is drawn with the account's bookings: it asks neither who is signed in nor the bookings", async () => {
    window.history.replaceState(null, "", "/my-booking");
    const urls = asked((u) => (u.startsWith("/api/auth/me") ? { user: { id: 7, name: "Aina Rahman" } } : u.startsWith("/api/my/bookings") ? { bookings: [], refunds: [] } : undefined));
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <MyBookingClient start={myBookingStartOf({ mine: [] })} />
        </LanguageProvider>
      )
    );
    await settle();
    expect(screen.queryByTestId("my-booking-to-account")).toBeNull();
    expect(screen.getByTestId("my-bookings")).toBeTruthy();
    // The header's one question is its own; the page asks nothing (B98).
    expect(urls.filter((u) => u.startsWith("/api/auth/me"))).toHaveLength(1);
    expect(urls.filter((u) => u.startsWith("/api/my/bookings"))).toEqual([]);
    expect(urls.filter((u) => u.startsWith("/api/my/usual"))).toEqual([]);
    expect(screen.queryByTestId("your-usual")).toBeNull();
    window.history.replaceState(null, "", "/");
  });

  it("a signed-in My Booking list shows restricted family sessions independently of the account's own bookings", async () => {
    window.history.replaceState(null, "", "/my-booking#family-session-91");
    const urls = asked(u => u === "/api/my/family" ? { sessions: [
      { bookingId: 91, names: ["Arjun"], participantIds: [41], date: addDays(todayISO(), 2), startMin: 600, endMin: 660, zone: "Asia/Kuala_Lumpur", venueName: "Arena", where: "Court 1", classTitle: null, sport: "badminton", bookedByYou: false },
    ] } : undefined);
    await act(async () => void render(<LanguageProvider locale="en"><MyBookingClient start={myBookingStartOf({ mine: [] })} /></LanguageProvider>));
    await settle();
    expect(screen.getByTestId("my-bookings")).toBeTruthy();
    const family = screen.getByTestId("family-session");
    expect(family.id).toBe("family-session-91");
    expect(family.textContent).toContain("Arjun");
    expect(family.textContent).toContain("Booked by someone else");
    expect(within(family).queryByRole("button")).toBeNull();
    expect(urls.filter(u => u === "/api/my/family")).toHaveLength(1);
    expect(urls.filter(u => u.startsWith("/api/my/bookings"))).toEqual([]);
    window.history.replaceState(null, "", "/");
  });

  it("shows signed-in make-ups and waiting-list offers on the My Booking list", async () => {
    window.history.replaceState(null, "", "/my-booking#waitlist");
    const urls = asked(u => u === "/api/my/waitlist" ? { entries: [
      { id: 81, status: "offered", label: "Junior swim", participantNames: ["Arjun"], offerToken: "offer-token", expiresInSeconds: 120 },
    ] } : u === "/api/my/makeups" ? { makeups: [
      { id: 5, className: "Junior swim", venueName: "Arena", missedDate: todayISO(), expiresOn: addDays(todayISO(), 7), status: "available", forName: "Arjun", used: null },
    ] } : undefined);
    await act(async () => void render(<LanguageProvider locale="en"><MyBookingClient start={myBookingStartOf({ mine: [] })} /></LanguageProvider>));
    await settle();
    const waitlist = screen.getByTestId("my-waitlist");
    expect(waitlist.id).toBe("waitlist");
    expect(waitlist.textContent).toContain("Arjun");
    expect(within(waitlist).getByRole("link").getAttribute("href")).toBe("/waitlist/offer-token");
    expect(screen.getByTestId("my-makeups").id).toBe("makeups");
    expect(within(screen.getByTestId("my-makeups")).getByRole("button", { name: "Choose a session" })).toBeTruthy();
    expect(urls.filter(u => u === "/api/my/waitlist")).toHaveLength(1);
    expect(urls.filter(u => u === "/api/my/makeups")).toHaveLength(1);
    expect(urls.filter(u => u.startsWith("/api/my/bookings"))).toEqual([]);
    window.history.replaceState(null, "", "/");
  });

  it("the dashboard asks the venue's waiting applications once for the two panels that show them", async () => {
    const urls = asked((u) => (u.startsWith("/api/admin/approvals") ? { requests: [], flags: [] } : undefined));
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <ApprovalsReview venueId={4} waitingOnly />
          <RevocationFlags venueId={4} />
        </LanguageProvider>
      )
    );
    await settle();
    expect(urls.filter((u) => u === "/api/admin/approvals?venueId=4&waiting=1")).toHaveLength(1);
  });

  it("a venue's page reads its booking terms once, not again for the next form it opens", async () => {
    const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
    const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 60, lengths: null, defaultLength: 60, noticeMinutes: 0 };
    const availability = [
      { court: COURT, grid: 60, unit: 1, policy: POLICY, starts: [{ minute: 480, maxLength: 60 }], slots: [{ minute: 480, hour: 8, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null }] },
    ];
    const terms = { cutoffHours: 24, lateKeep: null, giveBack: false, strikeLimit: null, strikeDays: 90, struckOutPays: false, holdMinutes: null, depositPercent: null, refundsAsCredit: false, version: "v1" };
    const urls = asked((u) =>
      u.includes("/api/availability")
        ? { availability, closure: null, memberRates: false }
        : u.includes("/api/auth/me")
          ? { user: null }
          : u.includes("/api/quote")
            ? { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }
            : u.includes("/terms")
              ? { terms, dismissed: null, you: null }
              : undefined
    );
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await settle();
    const open = async () => {
      await act(async () => void fireEvent.click(within(screen.getByRole("table")).getAllByRole("button")[0], { detail: 1 }));
      await settle(300);
    };
    await open();
    expect(screen.getByText(/Before you book/)).toBeTruthy();
    // The form closed, as it closes once a booking is made, and another opened.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Close, and choose another time" })));
    await settle();
    await open();
    expect(screen.getByText(/Before you book/)).toBeTruthy();
    expect(urls.filter((u) => u.startsWith("/api/venues/1/terms"))).toHaveLength(1);
  });
});


describe("confirmed customer session", () => {
  it("does not mistake an error response for a guest and retries after failure", async () => {
    forgetSignedInUser();
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: "Unavailable" }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ user: null }) });
    vi.stubGlobal("fetch", fetcher);
    await expect(signedInUser("/search")).rejects.toThrow();
    await expect(signedInUser("/search")).resolves.toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
