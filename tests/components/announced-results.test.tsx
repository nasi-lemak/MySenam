// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

import ClassesPage from "../../src/app/classes/page";
import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { myBookingStartOf } from "../helpers/my-booking-start";
import ClaimPage from "../../src/app/waitlist/[token]/page";
import GamesPage from "../../src/app/games/GamesClient";
import PreferencesPage from "../../src/app/games/preferences/page";
import PhonePage from "../../src/app/account/phone/page";
import JoinMembership from "../../src/components/JoinMembership";
import { LanguageProvider } from "../../src/components/Language";
import { Announcer, ANNOUNCER_ID } from "../../src/components/ui/Announcer";
import type { OpenGame } from "../../src/lib/games";
import type { MembershipPlan } from "../../src/lib/membership-plans";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * What an action did is said to a screen reader on the customer's main flows (SYS-A2 of the product redesign audit;
 * docs/development/design-system.md#announcing): booking a class place, cancelling a booking, joining a game, claiming
 * a place offered from a waiting list, and changes to the account. The words said are the words shown, in the reader's
 * language, in the one live region outside the page's content; a refusal already in an alert is not said twice.
 */

type Init = { method?: string; body?: string };
type Route = (url: string, init?: Init) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true, status = ok ? 200 : 409) => ({ ok, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: Init) => route(String(url), init) ?? json({}, false, 404))
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const at = (path: string) => window.history.replaceState(null, "", path);
const settle = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function show(node: React.ReactNode, locale: "en" | "ms" = "en") {
  await act(async () =>
    void render(
      <LanguageProvider locale={locale}>
        {node}
        <Announcer />
      </LanguageProvider>
    )
  );
  await settle();
}
/** What the live region says, once its next frame has come. */
async function said(): Promise<string> {
  await settle(40);
  return document.getElementById(ANNOUNCER_ID)?.textContent ?? "";
}
/** Shown on the page, apart from the words said to a screen reader. */
const shown = (text: string | RegExp) => screen.queryAllByText(text).some((el) => el.id !== ANNOUNCER_ID);

const DAY = addDays(todayISO(), 3);

describe("booking a class place", () => {
  const CLASS = { id: 77, venueId: 1, venueName: "Dialog Hall", venueArea: "Cheras", courtId: 3, name: "Morning Spin", instructor: "Ravi", sport: "gym", date: DAY, startHour: 9, endHour: 10, startMin: 540, endMin: 600, capacity: 10, enrolled: 4, price: 20, who: "anyone", seriesCode: null };

  async function enrol(locale: "en" | "ms" = "en") {
    await show(<ClassesPage />, locale);
    await act(async () => screen.getByRole("button", { name: /Enrol|Join|Daftar|Sertai/ }).click());
    const dialog = screen.getByRole("dialog", { name: "Morning Spin" });
    fireEvent.change(within(dialog).getByLabelText(/Name|Nama/), { target: { value: "Siti Test" } });
    fireEvent.change(within(dialog).getByLabelText(/Phone|Telefon/), { target: { value: "0123456789" } });
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    await settle();
  }

  it("says the place is booked, as the dialog's heading and first line say it, in the reader's language", async () => {
    const booking = { id: 9, code: "MS-CLASS1", totalPrice: 20, paymentStatus: "unpaid" };
    route = (u, init) =>
      u.includes("/api/classes/enrol") && init?.method === "POST"
        ? json({ booking, bookings: [booking], session: CLASS }, true, 201)
        : u.includes("/api/auth/me")
          ? json({ user: null })
          : u.startsWith("/api/classes?") || u === "/api/classes"
            ? json({ classes: [CLASS] })
            : undefined;
    await enrol();
    expect(screen.getByRole("dialog", { name: "You're enrolled" })).toBeTruthy();
    expect(await said()).toBe("You're enrolled Morning Spin with Ravi");
    expect(shown("Morning Spin with Ravi")).toBe(true);
  });

  it("says nothing more of a refusal, which is an alert where it is shown", async () => {
    route = (u, init) =>
      u.includes("/api/classes/enrol") && init?.method === "POST"
        ? json({ error: "This class is full." }, false)
        : u.includes("/api/auth/me")
          ? json({ user: null })
          : u.startsWith("/api/classes")
            ? json({ classes: [CLASS] })
            : undefined;
    await enrol();
    expect(screen.getByRole("alert").textContent).toBe("This class is full.");
    expect(await said()).toBe("");
  });
});

describe("cancelling a booking", () => {
  const paid = { id: 7, code: "MS-PAID01", courtId: 3, classId: null, date: addDays(todayISO(), 5), startHour: 18, endHour: 19, startMin: 1080, endMin: 1140, name: "Bala", phone: "0123000111", email: null, status: "confirmed", paymentStatus: "paid", totalPrice: 22, sharesPaid: 0, holdUntil: null, checkInToken: null, players: 1 };
  const found = { booking: paid, court: { id: 3, name: "Court 1", unmanned: false }, venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" }, payOnline: true, depositPercent: null, link: "/my-booking?code=MS-PAID01&t=abc.def" };

  it("on My Booking, says it is cancelled and where the money goes", async () => {
    at("/my-booking?code=MS-PAID01&t=abc.def");
    route = (u, init) =>
      u.startsWith("/api/bookings?")
        ? json(found)
        : u === "/api/bookings/cancel" && init?.method === "POST"
          ? json(JSON.parse(init.body!).preview ? { preview: null } : { booking: { ...paid, status: "cancelled" }, kept: null, refunds: [{ how: "card", amount: 22, status: "pending" }] })
          : undefined;
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-PAID01", found })} />);
    await act(async () => void screen.getByRole("button", { name: /^Cancel/ }).click());
    const dialog = screen.getByRole("dialog");
    const buttons = within(dialog).getAllByRole("button");
    await act(async () => void buttons[buttons.length - 1].click());
    await settle();
    const words = await said();
    expect(words.startsWith("Cancelled")).toBe(true);
    // The refund line is the one the booking shows.
    const refund = words.slice("Cancelled ".length);
    expect(refund.length).toBeGreaterThan(0);
    expect(shown(refund)).toBe(true);
  });
});

describe("joining a game", () => {
  const game = (over: Partial<OpenGame> = {}) =>
    ({ id: 12, bookingId: 70, bookingCode: "MS-HOST1", hostId: 5, hostName: "Aina", hostLevel: "intermediate", venueId: 1, venueName: "Arena PJ", area: "Petaling Jaya", timeZone: "Asia/Kuala_Lumpur", courtName: "Court 2", sport: "badminton", date: DAY, startHour: 20, endHour: 22, level: "intermediate", who: "anyone", spots: 3, joined: 1, held: 0, waiting: 0, visibility: "public", waitlist: true, intensity: "casual", adultsOnly: false, seriesId: null, share: 12.5, autoAccept: false, note: null, status: "open", payOnline: false, ...over }) as OpenGame;

  function routes(join: () => unknown) {
    route = (u, init) => {
      const path = u.split("?")[0];
      if (path === "/api/games/12" && init?.method === "POST") return join();
      if (path === "/api/games") return json({ games: [game()], signedIn: true });
      if (path === "/api/my/games") return json({ hosting: [], playing: [], noShows: 0, maxNoShows: 3 });
      if (path === "/api/my/levels") return json({ levels: {} });
      if (path === "/api/games/series") return json({ series: [] });
      if (path === "/api/my/bookings") return json({ bookings: [] });
      if (path === "/api/sports") return json({ sports: ["badminton"] });
      return undefined;
    };
  }

  it("says the request went, once the game shows it", async () => {
    routes(() => json({ ok: true }));
    await show(<GamesPage />);
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-12")).getByRole("button", { name: "Ask to join" })));
    await settle();
    expect(await said()).toBe("Done.");
  });

  it("a refusal beside the game is its own alert, and is not said again", async () => {
    routes(() => json({ error: "This game is for players who say they are 18 or over.", code: "ADULTS_ONLY" }, false, 403));
    await show(<GamesPage />);
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-12")).getByRole("button", { name: "Ask to join" })));
    await settle();
    expect(screen.getByTestId("join-outcome-12").getAttribute("role")).toBe("alert");
    expect(await said()).toBe("");
  });

  it("says the player's own level saved, in Malay for a Malay reader", async () => {
    window.history.replaceState(null, "", "/games?sport=badminton");
    routes(() => json({ ok: true }));
    const base = route;
    route = (u, init) => (u === "/api/my/levels" && init?.method === "PUT" ? json({ levels: { badminton: "beginner" } }) : base(u, init));
    await show(<GamesPage />, "ms");
    // The player's own level is under More filters (docs/features/matchmaking.md#finding-open-games).
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Lagi penapis" })));
    const level = screen.getAllByRole("combobox").find((s) => [...(s as HTMLSelectElement).options].some((o) => o.value === "beginner")) as HTMLSelectElement;
    expect(level).toBeTruthy();
    await act(async () => void fireEvent.change(level, { target: { value: "beginner" } }));
    expect(await said()).toBe("Disimpan.");
  });
});

describe("claiming a place offered from a waiting list", () => {
  const offer = { venue: { id: 2, name: "SmashPoint", area: "PJ", address: "1 Jalan", timeZone: "Asia/Kuala_Lumpur" }, kind: "court", what: "Court 1", instructor: null, date: "2030-05-03", startMin: 1080, endMin: 1140, places: 1, forNames: [], price: 22, offerEnds: "2030-05-01 10:30:00", holdMinutes: null, payOnline: false };
  const booking = { id: 7, code: "MS-CLAIM1", courtId: 3, classId: null, date: "2030-05-03", startHour: 18, endHour: 19, startMin: 1080, endMin: 1140, name: "Bala", phone: "0123000111", status: "confirmed", paymentStatus: "unpaid", totalPrice: 22, players: 1 };

  it("says the place is theirs, as the heading and the line under it say", async () => {
    const claim = json({ booking, bookings: [booking], session: null, holdUntil: null, court: { id: 3, name: "Court 1" }, venue: offer.venue, payOnline: false, link: "tok.sig" });
    route = (u, init) => (u.startsWith("/api/waitlist/claim?") ? json({ offer }) : u === "/api/waitlist/claim" && init?.method === "POST" ? claim : undefined);
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await settle();
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    await settle();
    expect(await said()).toBe("The place is yours Court 1");
    expect(shown("The place is yours")).toBe(true);
  });

  it("says why a claim did not go, with the heading it is shown under", async () => {
    route = (u, init) =>
      u.startsWith("/api/waitlist/claim?") ? json({ offer }) : u === "/api/waitlist/claim" && init?.method === "POST" ? json({ error: "Someone else took this place." }, false) : undefined;
    await show(<ClaimPage params={Promise.resolve({ token: "abc" })} />);
    await settle();
    await act(async () => void screen.getByRole("button", { name: "Claim my place" }).click());
    await settle();
    const words = await said();
    expect(words.endsWith("Someone else took this place.")).toBe(true);
    expect(shown("Someone else took this place.")).toBe(true);
  });
});

describe("changes to the account", () => {
  it("playing preferences: says they are saved, and a refusal", async () => {
    const profile = { area: "Subang", near: null, maxKm: 10, days: [], times: [], intensity: "casual", maxShare: 15, adult: true, discoverable: false, invitable: false, notifyMatches: "none" };
    let answer: unknown = json({ profile });
    route = (u, init) =>
      u === "/api/my/profile" && init?.method === "PUT"
        ? answer
        : u === "/api/my/profile"
          ? json({ profile })
          : u === "/api/players/blocks"
            ? json({ blocks: [] })
            : undefined;
    await show(<PreferencesPage />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(await said()).toBe("Saved.");
    expect(shown("Saved.")).toBe(true);
    answer = json({ error: "Choose an area." }, false, 400);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(await said()).toBe("Choose an area.");
  });

  it("a phone number: says the code was sent, and a refusal", async () => {
    at("/account/phone");
    let send: unknown = json({ status: { phone: "", verified: false, checks: true, methods: { code: true, codeBy: "sms" } } });
    route = (u, init) =>
      u === "/api/my/phone" && init?.method === "POST"
        ? send
        : u === "/api/my/phone"
          ? json({ phone: "", verified: false, checks: true, methods: { code: true, codeBy: "sms" } })
          : undefined;
    await show(<PhonePage />);
    fireEvent.change(document.querySelector("input[type=tel]")!, { target: { value: "0123456789" } });
    send = json({ error: "That number cannot be used." }, false, 400);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /SMS/ })));
    expect(await said()).toBe("That number cannot be used.");
    send = json({ status: { phone: "0123456789", verified: false, checks: true, methods: { code: true, codeBy: "sms" } } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /SMS/ })));
    const words = await said();
    expect(words).toContain("0123456789");
    expect(shown(words)).toBe(true);
  });

  it("a membership's automatic renewal: says it is stopped, and a refusal", async () => {
    let answer: unknown = json({ error: "Could not stop it." }, false);
    route = (u, init) => (u === "/api/my/membership?renewal=3" && init?.method === "DELETE" ? answer : undefined);
    await show(
      <JoinMembership
        venueId={1}
        plans={[{ id: 7, venueId: 1, name: "Quarterly", months: 3, price: 120 }] as MembershipPlan[]}
        standing={{ kind: "early", until: "2027-01-20", from: "2026-12-06" }}
        canAutoRenew
        renewal={{ id: 3, venueId: 1, planId: 7, until: "2027-01-20" }}
      />
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stop renewing" })));
    expect(await said()).toBe("Could not stop it.");
    answer = json({ ok: true });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stop renewing" })));
    const words = await said();
    expect(words).toMatch(/Nothing more will be charged/);
    expect(shown(words)).toBe(true);
  });
});
