// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
import { GameCard, gameAction, gamePlaces } from "../../src/components/games/GameCard";
import { GameCards } from "../../src/components/home/HomeDiscovery";
import { GameSummary } from "../../src/components/games/GameSummary";
import { InviteCodeEntry } from "../../src/components/games/InviteCodeEntry";
import { CostExplained } from "../../src/components/games/CostExplained";
import { gameFiltersSearch, readGameFilters } from "../../src/components/games/game-filters";
import { translator } from "../../src/lib/i18n";
import type { OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Social games on /games and wherever a game is shown (docs/features/matchmaking.md): the shared card, the choices
 * kept in the address, the summary of one game, typing an invitation code, the host's cost explained, and Host a game.
 */

const t = translator("en");
const day = addDays(todayISO(), 3);

function game(over: Partial<OpenGame> = {}): OpenGame {
  return {
    id: 12,
    bookingId: 70,
    bookingCode: "MS-HOST1",
    hostId: 5,
    hostName: "Aina",
    hostLevel: "intermediate",
    venueId: 1,
    venueName: "Arena PJ",
    area: "Petaling Jaya",
    timeZone: "Asia/Kuala_Lumpur",
    courtName: "Court 2",
    sport: "badminton",
    date: day,
    startHour: 20,
    endHour: 22,
    level: "intermediate",
    who: "anyone",
    spots: 3,
    joined: 1,
    held: 0,
    waiting: 0,
    visibility: "public",
    waitlist: true,
    intensity: "casual",
    adultsOnly: false,
    seriesId: null,
    share: 12.5,
    autoAccept: false,
    note: null,
    status: "open",
    payOnline: true,
    ...over,
  } as OpenGame;
}

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((url: string) => Reply)>;
let calls: { url: string; method: string }[];

beforeEach(() => {
  calls = [];
  routes = { "/api/sports": { body: { sports: ["badminton", "pickleball"] } } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      const path = url.split("?")[0];
      const route = routes[`${method} ${path}`] ?? routes[path];
      const reply = typeof route === "function" ? route(url) : (route ?? { status: 404, body: {} });
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  document.cookie = "ms_play_sport=; path=/; max-age=0";
});
const settle = () => act(async () => {});
const gameCalls = () => calls.filter((c) => c.url.startsWith("/api/games?")).map((c) => c.url);

describe("the game card", () => {
  it("shows what the game holds: sport, day and hours, venue and area, distance, level, who, players and places, host, share to the venue", () => {
    render(<GameCard t={t} game={game({ who: "women", adultsOnly: true, distanceKm: 3.4 })} href="/games?game=12" testId="card" />);
    const card = screen.getByTestId("card");
    expect(card.getAttribute("href")).toBe("/games?game=12");
    expect(card.textContent).toContain("Badminton");
    expect(card.textContent).toContain("8:00 PM – 10:00 PM");
    expect(card.textContent).toContain("Arena PJ · Petaling Jaya · 3.4 km");
    expect(within(card).getByText("Intermediate")).toBeTruthy();
    expect(within(card).getByText("♀ Women only")).toBeTruthy();
    expect(within(card).getByText("18+")).toBeTruthy();
    // The host plays too: one accepted besides them makes two of four.
    expect(within(card).getByTestId("game-places-12").textContent).toBe("2 of 4 players, host included · 2 spots left");
    expect(within(card).getByText(/Hosted by Aina \(Intermediate\)/)).toBeTruthy();
    expect(within(card).getByText("RM12.50 each")).toBeTruthy();
    expect(within(card).getByText("to the venue")).toBeTruthy();
    // Nothing the game does not hold, and never the booking's code.
    expect(card.textContent).not.toContain("MS-HOST1");
    expect(card.querySelector("img")).toBeNull();
  });

  it("words the way in by how the game takes players", () => {
    expect(gameAction(game({ autoAccept: true }))).toBe("join");
    expect(gameAction(game())).toBe("ask");
    expect(gameAction(game({ joined: 2, held: 1, waiting: 2 }))).toBe("waitlist");
    expect(gameAction(game({ joined: 3, waitlist: false }))).toBe("view");
    expect(gameAction(game({ yours: true }))).toBe("view");
    expect(gameAction(game({ mine: { playerId: 1, status: "requested", paid: false, expiresAt: null } }))).toBe("view");
    // A place held for somebody is taken; the waiting are not counted as in.
    expect(gamePlaces(game({ joined: 2, held: 1, waiting: 2 }))).toEqual({ playing: 3, of: 4, left: 0, waiting: 2, full: true });
    render(<GameCard t={t} game={game({ joined: 3, waiting: 2 })} href="/x" testId="full" />);
    expect(within(screen.getByTestId("full")).getByTestId("game-places-12").textContent).toBe("4 of 4 players, host included · Full, 2 waiting");
    expect(within(screen.getByTestId("full")).getByTestId("game-action-12").textContent).toBe("Join the waiting list →");
  });

  it("is the front page's game card too, each leading to its game's summary; free said as free", () => {
    render(<GameCards t={t} games={[game(), game({ id: 13, share: 0, autoAccept: true })]} />);
    const links = within(screen.getByTestId("home-games")).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/games?game=12", "/games?game=13"]);
    expect(within(links[1]).getByText("Free to join")).toBeTruthy();
    expect(within(links[1]).getByTestId("game-action-13").textContent).toBe("Join →");
    expect(within(links[0]).getByTestId("game-action-12").textContent).toBe("Ask to join →");
  });
});

describe("the choices in the address", () => {
  it("reads and writes each choice, keeping the game it names, and the phone's own place only to about a kilometre", () => {
    const q = new URLSearchParams(`sport=pickleball&date=${day}&level=beginner&who=women&near=3.13901,101.68686&km=25&game=44&link=abc`);
    const f = readGameFilters(q, 15);
    expect(f).toEqual({ sport: "pickleball", date: day, level: "beginner", who: "women", near: { lat: 3.13901, lng: 101.68686, km: 25, where: null }, venue: null, price: null, places: null });
    expect(gameFiltersSearch(f, q)).toBe(`?game=44&link=abc&sport=pickleball&date=${day}&level=beginner&who=women&near=3.14%2C101.69&km=25`);
    expect(gameFiltersSearch({ ...f, near: { lat: 3.1179, lng: 101.6777, km: 10, where: "Bangsar" } }, new URLSearchParams())).toContain("near=3.118%2C101.678&km=10&where=Bangsar");
    // What is not understood is left out.
    expect(readGameFilters(new URLSearchParams("who=martians&level=pro&date=1999-01-01"), 15)).toEqual({ sport: "", date: "", level: "", who: "anyone", near: null, venue: null, price: null, places: null });
  });

  it("starts from the address, writes each choice back as a new step, and goes back to the one before", async () => {
    window.history.replaceState(null, "", "/games?sport=badminton&who=women");
    routes["/api/games"] = { body: { games: [game()], days: null, signedIn: false } };
    render(<GamesPage />);
    await settle();
    expect(gameCalls()).toEqual(["/api/games?sport=badminton&who=women"]);
    const before = window.history.length;
    fireEvent.click(screen.getByRole("button", { name: /Pickleball/ }));
    await settle();
    expect(window.location.search).toBe("?sport=pickleball&who=women");
    expect(window.history.length).toBe(before + 1);
    // Chosen by hand: remembered for half a year for the default sport (decision D2).
    expect(document.cookie).toContain("ms_play_sport=pickleball");
    fireEvent.click(screen.getByRole("button", { name: "All sports" }));
    await settle();
    // All sports chosen by hand is kept in the address, so a reload or a link does not bring a default sport back.
    expect(window.location.search).toBe("?sport=all&who=women");
    expect(gameCalls().at(-1)).toBe("/api/games?who=women");
    expect(document.cookie).toContain("ms_play_sport=all");
    // Back: the address before, and the choices with it; the games shown stay until the new ones come.
    await act(async () => {
      window.history.replaceState(null, "", "/games?sport=pickleball&who=women");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(gameCalls().at(-1)).toBe("/api/games?sport=pickleball&who=women");
    expect(screen.getByRole("button", { name: /Pickleball/ }).className).toContain("bg-brand-600");
    expect(screen.getByTestId("game-12")).toBeTruthy();
    expect(window.location.search).toBe("?sport=pickleball&who=women");
  });

  it("tidies an address handed over in place, without a step of its own", async () => {
    window.history.replaceState(null, "", "/games?near=3.13901,101.68686&km=25&game=9");
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    const before = window.history.length;
    render(<GamesPage />);
    await settle();
    // The phone's own point was searched as given, and is kept in the address to about a kilometre.
    expect(gameCalls()[0]).toBe("/api/games?near=3.13901%2C101.68686&km=25");
    expect(window.location.search).toBe("?game=9&near=3.14%2C101.69&km=25");
    expect(window.history.length).toBe(before);
  });

  it("says nothing matches the choices, with a way to widen each; with no choices, that there is nothing yet and how to host", async () => {
    routes["/api/games"] = { body: { games: [], days: {}, signedIn: false } };
    window.history.replaceState(null, "", `/games?sport=badminton&date=${day}`);
    render(<GamesPage />);
    await settle();
    expect(screen.getByText("No open games match these choices.")).toBeTruthy();
    const empty = () => within(screen.getByTestId("empty-state"));
    fireEvent.click(empty().getByRole("button", { name: "Any day" }));
    await settle();
    expect(window.location.search).toBe("?sport=badminton");
    fireEvent.click(empty().getByRole("button", { name: "All sports" }));
    await settle();
    expect(screen.getByText("No open games match. Open your own booking and players will find you.")).toBeTruthy();
    const host = within(screen.getByTestId("empty-state")).getByRole("link", { name: "Sign in to host a game" });
    // *All sports* picked by hand goes on to hosting, which then offers the next booking of any sport (docs/features/matchmaking.md).
    expect(host.getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games/host?sport=all")}`);
  });
});

describe("the sport /games opens on (decision D2)", () => {
  it("is the server's default when the address names no sport: shown at once, written into the address in place", async () => {
    window.history.replaceState(null, "", "/games?date=" + day);
    routes["/api/games"] = { body: { games: [game()], days: null, signedIn: false } };
    const before = window.history.length;
    render(<GamesPage defaultSport="badminton" />);
    await settle();
    // The first load already asks for the default: nothing loads for all sports and then switches.
    expect(gameCalls()).toEqual([`/api/games?sport=badminton&date=${day}`]);
    expect(window.location.search).toBe(`?sport=badminton&date=${day}`);
    expect(window.location.hash).toBe("");
    expect(window.history.length).toBe(before);
    expect(screen.getByRole("button", { name: /Badminton/ }).className).toContain("bg-brand-600");
  });

  it("gives way to a sport in the address, and to all sports chosen there", async () => {
    window.history.replaceState(null, "", "/games?sport=pickleball");
    routes["/api/games"] = { body: { games: [], days: null, signedIn: false } };
    render(<GamesPage defaultSport="badminton" />);
    await settle();
    expect(gameCalls()).toEqual(["/api/games?sport=pickleball"]);
    cleanup();
    calls = [];
    window.history.replaceState(null, "", "/games?sport=all");
    render(<GamesPage defaultSport="badminton" />);
    await settle();
    expect(gameCalls()).toEqual(["/api/games?"]);
    expect(window.location.search).toBe("?sport=all");
    expect(screen.getByRole("button", { name: "All sports" }).className).toContain("bg-brand-600");
  });
});

describe("Host a game", () => {
  it("keeps legacy anchor links focused and preserves the booking query for sign-in", async () => {
    window.history.replaceState(null, "", "/games?booking=MS-OLD#open-game");
    routes["/api/my/games"] = { status: 401, body: {} };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("host-game-page")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in to host a game" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games/host?booking=MS-OLD")}`);
    expect(gameCalls()).toEqual([]);
  });

  it("sends somebody signed out to sign in and back to the form; somebody signed in straight to it", async () => {
    routes["/api/games"] = { body: { games: [game()], signedIn: false } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("host-game").getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games/host")}`);
    cleanup();
    routes["/api/games"] = { body: { games: [game()], signedIn: true } };
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/games/series"] = { body: { series: [] } };
    routes["/api/my/bookings"] = {
      body: {
        bookings: [
          { code: "MS-OK", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 40, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" },
          { code: "MS-SPLIT", date: day, startHour: 9, endHour: 10, status: "confirmed", totalPrice: 20, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" },
        ],
      },
    };
    // The server's own rules: a booking split with friends is not one a game opens on (B112).
    routes["/api/games/hostable"] = { body: { codes: ["MS-OK"] } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("host-game").getAttribute("href")).toBe("/games/host");
    expect(screen.getByTestId("my-games-link").getAttribute("href")).toBe("/games/mine");
    expect(screen.queryByTestId("open-game")).toBeNull();
    cleanup();
    calls = [];
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.getByTestId("host-game-page")).toBeTruthy();
    expect(gameCalls()).toEqual([]);
    expect(screen.queryByTestId("host-game")).toBeNull();
    expect(screen.getByTestId("host-more-options").hasAttribute("open")).toBe(false);
    const booking = screen.getByLabelText("Booking") as HTMLSelectElement;
    expect([...booking.options].map((o) => o.value)).toEqual(["MS-OK"]);
    // The cost, worked out from the form: RM40 court, three players wanted at RM10 each (the even split).
    fireEvent.change(screen.getByLabelText("Players wanted"), { target: { value: "3" } });
    const cost = screen.getByTestId("cost-explained");
    expect(cost.textContent).toContain("The court: RM40.00, your booking.");
    expect(cost.textContent).toContain("3 players each pay RM10.00 to the venue towards it.");
    expect(cost.textContent).toContain("If every place fills, your part is RM10.00.");
    expect(cost.textContent).toContain("Places left empty are yours: each adds RM10.00 to your part");
    expect(cost.textContent).toContain("Nobody pays you: shares go to the venue.");
    routes["POST /api/games"] = { body: { game: game({ id: 42 }) } };
    await act(async () => fireEvent.submit(screen.getByTestId("open-game").querySelector("form")!));
    await settle();
    expect(screen.getByTestId("host-success-actions").querySelector("a")?.getAttribute("href")).toBe("/games/mine?game=42");
    expect(screen.queryByTestId("open-game")).toBeNull();
  });

  it("does not silently choose another booking when the named booking is unavailable", async () => {
    window.history.replaceState(null, "", "/games/host?booking=MS-GONE");
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/my/bookings"] = { body: { bookings: [{ code: "MS-OTHER", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 40, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" }] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-OTHER"] } };
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.getByTestId("named-booking-unavailable")).toBeTruthy();
    expect(screen.queryByLabelText("Booking")).toBeNull();
    expect(screen.queryByRole("button", { name: "Find players" })).toBeNull();
  });

  it("waits for server eligibility and allows a retry without offering unchecked bookings", async () => {
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/my/bookings"] = { body: { bookings: [{ code: "MS-OK", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 40, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" }] } };
    routes["/api/games/hostable"] = { status: 503, body: {} };
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.getByTestId("host-bookings-error")).toBeTruthy();
    expect(screen.queryByLabelText("Booking")).toBeNull();
    routes["/api/games/hostable"] = { body: { codes: ["MS-OK"] } };
    await act(async () => fireEvent.click(within(screen.getByTestId("host-bookings-error")).getByRole("button")));
    await settle();
    expect((screen.getByLabelText("Booking") as HTMLSelectElement).value).toBe("MS-OK");
  });

  it("says a free game is free, and the host's part is the court", () => {
    render(<CostExplained t={t} total={30} spots={1} share={0} />);
    const cost = screen.getByTestId("cost-explained");
    expect(cost.textContent).toContain("The court: RM30.00, your booking.");
    expect(cost.textContent).toContain("Nothing: the court is the host's booking.");
    expect(cost.textContent).not.toContain("each pay");
  });
});

describe("a court already paid in full (B113)", () => {
  it("is said on the card, the summary and the host's form: shares closed, nobody sent to the host, in every language", () => {
    const paid = game({ courtPaid: true });
    render(<GameCard t={t} game={paid} href="/x" testId="card" />);
    expect(within(screen.getByTestId("card")).getByText("Court paid: no shares")).toBeTruthy();
    expect(within(screen.getByTestId("card")).queryByText("RM12.50 each")).toBeNull();
    render(<GameSummary t={t} game={paid} heading="h" action={<button>Join</button>} />);
    expect(screen.getByTestId("game-summary-cost").textContent).toBe(
      "Nothing: the court is paid already, so this game takes no shares. Nobody pays the host, and joining books no court."
    );
    expect(screen.getByTestId("game-summary-rules").textContent).not.toContain("change the share");
    render(<CostExplained t={t} total={30} spots={2} share={10} courtPaid />);
    const cost = screen.getByTestId("cost-explained").textContent!;
    expect(cost).toContain("Your booking is paid already, so this game takes no shares: players join free.");
    expect(cost).not.toContain("each pay");
    for (const locale of ["en", "ms", "zh", "ta"] as const) {
      const said = translator(locale);
      for (const key of ["games.card.courtPaid", "games.courtPaid", "games.sum.courtPaid", "games.cost.courtPaid", "mail.game.courtPaid", "err.SHARE_COURT_PAID", "err.GAME_COURT_PAID"] as const) {
        const words = said(key);
        expect(words, `${key} in ${locale}`).not.toBe(key);
        if (locale !== "en") expect(words, `${key} in ${locale}`).not.toBe(t(key));
        // Nothing tells a player to pay, or settle with, the host.
        expect(words).not.toMatch(/host|hos\b|发起人|நடத்துபவர்/i);
      }
    }
  });

  it("offers no share on the host's form for a booking paid in full, and opens the game free to join", async () => {
    routes["/api/my/bookings"] = {
      body: {
        bookings: [
          { code: "MS-PAID1", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 40, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton", paymentStatus: "paid" },
        ],
      },
    };
    routes["/api/games"] = { body: { games: [], signedIn: true } };
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-PAID1"] } };
    routes["POST /api/games"] = { body: { ok: true } };
    render(<GamesPage hostOnly />);
    await settle();
    await settle();
    const share = screen.getByLabelText(/Each player pays/) as HTMLInputElement;
    expect(share.disabled).toBe(true);
    expect(share.value).toBe("0");
    expect(screen.getByTestId("cost-explained").textContent).toContain("Your booking is paid already, so this game takes no shares");
  });
});

describe("one game's summary", () => {
  it("answers what, where, when, who hosts, the level, who can join, the places, what each pays the venue and how", () => {
    render(<GameSummary t={t} game={game({ adultsOnly: true, note: "Doubles, friendly" })} heading="A game shared with you" action={<button>Ask to join</button>} />);
    const box = screen.getByTestId("shared-game");
    const text = box.textContent!;
    expect(text).toContain("Badminton · Arena PJ");
    expect(text).toContain("8:00 PM – 10:00 PM");
    expect(text).toContain("Arena PJ, Court 2 · Petaling Jaya");
    expect(text).toContain("HostAina (Intermediate)");
    expect(text).toContain("LevelIntermediate · Casual");
    expect(text).toContain("Who can joinAnyone · 18 and over, as each player declares");
    expect(within(box).getByTestId("game-places-12").textContent).toBe("2 of 4 players, host included · 2 spots left");
    expect(within(box).getByTestId("game-summary-cost").textContent).toBe(
      "RM12.50 to Arena PJ, online once you are in, towards the court. Nobody pays the host, and joining books no court."
    );
    expect(within(box).getByTestId("game-summary-join").textContent).toBe("The host decides: ask, and you are in once they accept.");
    expect(text).toContain("From Aina: “Doubles, friendly”");
    const rules = within(box).getByTestId("game-summary-rules").textContent!;
    expect(rules).toContain("If you leave: you can leave until it starts; a share you paid is refunded by the venue");
    expect(rules).toContain("If it is called off, or its booking cancelled");
    expect(rules).toContain("If it does not fill: it goes ahead with those in it");
    expect(rules).toContain("The host can change the share only until somebody has paid theirs");
    expect(text).not.toContain("MS-HOST1");
    expect(within(box).getByRole("button", { name: "Ask to join" })).toBeTruthy();
  });

  it("discloses a timed payment hold before joining without promising a confirmed place", () => {
    const { rerender } = render(<GameSummary t={t} game={game({ payOnline: true, autoAccept: true, sharePaymentMinutes: 30 })} heading="h" action={<button>Join</button>} />);
    const terms = screen.getByTestId("game-payment-terms");
    expect(terms.textContent).toContain("Joining or asking to join does not charge you.");
    expect(terms.textContent).toContain("Once accepted, pay within 30 minutes or before the game starts");
    expect(terms.textContent).toContain("the venue owes back any share you paid");
    expect(screen.getByTestId("game-summary-join").textContent).toBe("Join to reserve a place, then pay within the stated window.");
    rerender(<GameSummary t={t} game={game({ payOnline: true, autoAccept: false, sharePaymentMinutes: 30 })} heading="h" />);
    expect(screen.getByTestId("game-summary-join").textContent).toBe("The host decides. If accepted, your place is held until the payment deadline.");
    rerender(<GameSummary t={t} game={game({ payOnline: false, sharePaymentMinutes: 30 })} heading="h" />);
    expect(screen.getByTestId("game-payment-terms").textContent).not.toContain("within 30 minutes");
    rerender(<GameSummary t={t} game={game({ payOnline: true, share: 0, sharePaymentMinutes: 30 })} heading="h" />);
    expect(screen.queryByTestId("game-payment-terms")).toBeNull();
    rerender(<GameSummary t={t} game={game({ payOnline: true, courtPaid: true, sharePaymentMinutes: 30 })} heading="h" />);
    expect(screen.queryByTestId("game-payment-terms")).toBeNull();
  });

  it("says how each kind of game is joined and paid, and offers no way in to one not taking players", () => {
    const { rerender } = render(<GameSummary t={t} game={game({ payOnline: false, autoAccept: true })} heading="h" action={<button>Join</button>} />);
    expect(screen.getByTestId("game-summary-cost").textContent).toContain("RM12.50 to Arena PJ, at its counter, towards the court.");
    expect(screen.getByTestId("game-summary-join").textContent).toBe("The host lets everybody in: join and you are in.");
    rerender(<GameSummary t={t} game={game({ joined: 3, waitlist: false, share: 0 })} heading="h" action={<button>Join</button>} />);
    expect(screen.getByTestId("game-summary-cost").textContent).toContain("Nothing: the court is the host's booking.");
    expect(screen.getByTestId("game-summary-join").textContent).toBe("It is full and keeps no waiting list.");
    expect(screen.getByTestId("game-summary-rules").textContent).not.toContain("change the share");
    rerender(<GameSummary t={t} game={game({ status: "cancelled" })} heading="h" action={<button>Join</button>} />);
    expect(screen.getByTestId("game-summary-join").textContent).toBe("Called off");
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });

  it("on /games?game=ID shows the summary of a game opened by its code, with the join that fits it", async () => {
    window.history.replaceState(null, "", "/games?game=44&link=K7Q4-MXR2");
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    routes["/api/games/44"] = { body: { game: game({ id: 44, visibility: "private", venueName: "Hall Cheras" }) } };
    render(<GamesPage />);
    await settle();
    expect(calls.some((c) => c.url === "/api/games/44?link=K7Q4-MXR2")).toBe(true);
    const box = screen.getByTestId("shared-game");
    expect(within(box).getByTestId("game-summary-cost").textContent).toContain("RM12.50 to Hall Cheras");
    expect(within(box).getByRole("link", { name: "Sign in to join" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games?game=44&link=K7Q4-MXR2")}`);
  });
});

describe("the join on the page", () => {
  it("offers no waiting list on a full game that keeps none, as its summary says", async () => {
    window.history.replaceState(null, "", "/games?game=45");
    routes["/api/games"] = { body: { games: [], signedIn: true } };
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/games/series"] = { body: { series: [] } };
    routes["/api/games/45"] = { body: { game: game({ id: 45, joined: 3, waitlist: false }) } };
    render(<GamesPage />);
    await settle();
    const box = screen.getByTestId("shared-game");
    expect(within(box).getByTestId("game-summary-join").textContent).toBe("It is full and keeps no waiting list.");
    expect(within(box).queryByRole("button", { name: "Join the waiting list" })).toBeNull();
  });
});

describe("Have an invitation code?", () => {
  let assigned: string | null;
  const real = window.location;
  beforeEach(() => {
    assigned = null;
    Object.defineProperty(window, "location", { configurable: true, value: { ...real, assign: (u: string) => (assigned = u) } });
  });
  afterEach(() => Object.defineProperty(window, "location", { configurable: true, value: real }));

  it("opens the game a code leads to, the code standing where its link would", async () => {
    routes["/api/games/code"] = { body: { gameId: 44 } };
    render(<InviteCodeEntry />);
    expect(screen.getByRole("button", { name: "Join with a code" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Have an invitation code?"), { target: { value: " k7q4-mxr2 " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join with a code" }));
    });
    expect(calls.at(-1)?.url).toBe("/api/games/code?code=k7q4-mxr2");
    expect(assigned).toBe("/games?game=44&link=k7q4-mxr2");
  });

  it("gives the one answer for any code that leads nowhere, and goes nowhere", async () => {
    routes["/api/games/code"] = { status: 404, body: { error: "That code does not lead to a game. Check it with whoever gave it to you.", code: "GAME_CODE_INVALID" } };
    render(<InviteCodeEntry />);
    fireEvent.change(screen.getByLabelText("Have an invitation code?"), { target: { value: "AAAA-BBBB" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join with a code" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("That code does not lead to a game. Check it with whoever gave it to you.");
    expect(assigned).toBeNull();
  });

  it("is on /games", async () => {
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("invite-code")).toBeTruthy();
  });
});

describe("task-focused discovery", () => {
  it("leaves personal games and weekly tools in their workspace; recommendations are on demand", async () => {
    routes["/api/games"] = { body: { games: [game()], signedIn: true } };
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/my/games"] = { body: { hosting: [game({ id: 77, yours: true })], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/games/series"] = { body: { series: [] } };
    routes["/api/games/recommended"] = { body: { games: [], excluded: {}, basis: { hasPoint: false, area: null, levels: {} } } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("game-12")).toBeTruthy();
    expect(screen.queryByTestId("hosted-77")).toBeNull();
    expect(screen.queryByTestId("weekly-games")).toBeNull();
    expect(calls.some((c) => c.url === "/api/my/games" || c.url === "/api/games/series" || c.url.startsWith("/api/games/recommended"))).toBe(false);
    expect(screen.getByTestId("my-games-link").getAttribute("href")).toBe("/games/mine");
    await act(async () => fireEvent.click(within(screen.getByTestId("suggestions-disclosure")).getByRole("button", { name: "Suggested for you" })));
    await settle();
    expect(screen.getByTestId("suggested")).toBeTruthy();
  });

  it("opens just the owned game on a legacy shared address", async () => {
    window.history.replaceState(null, "", "/games?game=77");
    routes["/api/games"] = { body: { games: [], signedIn: true } };
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/my/games"] = { body: { hosting: [game({ id: 77, yours: true }), game({ id: 78, yours: true })], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("hosted-77")).toBeTruthy();
    expect(screen.queryByTestId("hosted-78")).toBeNull();
    expect(calls.some((c) => c.url === "/api/games/series")).toBe(false);
  });
});

describe("booking recommendations for hosting", () => {
  const booked = (code: string, sport: "badminton" | "pickleball", startHour: number) => ({
    code, sport, date: day, startHour, endHour: startHour + 1, status: "confirmed", totalPrice: 40,
    classId: null, courtName: code, venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur",
  });
  function setup(bookings: ReturnType<typeof booked>[], codes = bookings.map((b) => b.code)) {
    routes["/api/my/games"] = { body: { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] } };
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["/api/games/hostable"] = { body: { codes } };
  }

  it("recommends the soonest eligible booking for the selected sport, not the API's first row", async () => {
    window.history.replaceState(null, "", "/games/host?sport=badminton");
    setup([booked("MS-LATE", "badminton", 21), booked("MS-OTHER", "pickleball", 8), booked("MS-NEXT", "badminton", 18), booked("MS-REFUSED", "badminton", 9)], ["MS-LATE", "MS-OTHER", "MS-NEXT"]);
    render(<GamesPage hostOnly />);
    await settle();
    const picker = screen.getByLabelText("Booking") as HTMLSelectElement;
    expect(picker.value).toBe("MS-NEXT");
    expect([...picker.options].map((o) => o.value)).toEqual(["MS-NEXT", "MS-LATE", "MS-OTHER"]);
    expect(screen.getByTestId("host-selected-booking").textContent).toContain("Your next eligible Badminton booking.");
    fireEvent.change(screen.getByLabelText(/Each player pays/), { target: { value: "7.5" } });
    fireEvent.change(picker, { target: { value: "MS-LATE" } });
    expect((screen.getByLabelText(/Each player pays/) as HTMLInputElement).value).toBe("");
    expect(screen.getByTestId("host-selected-booking").textContent).toContain("Selected booking");
  });

  it("does not substitute another sport automatically", async () => {
    window.history.replaceState(null, "", "/games/host?sport=badminton");
    setup([booked("MS-OTHER", "pickleball", 18)]);
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.getByTestId("host-other-sports")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Find players" })).toBeNull();
    expect(screen.getByRole("link", { name: "Book a Badminton court to host" }).getAttribute("href")).toBe("/search?sport=badminton&host=1");
    fireEvent.change(screen.getByLabelText("Use another booking"), { target: { value: "MS-OTHER" } });
    expect(screen.getByTestId("host-selected-booking").textContent).toContain("Pickleball");
    expect(screen.getByRole("button", { name: "Find players" })).toBeTruthy();
  });

  it("preserves an explicitly named eligible booking even if another is earlier or matches the sport", async () => {
    window.history.replaceState(null, "", "/games/host?sport=badminton&booking=ms-chosen");
    setup([booked("MS-EARLY", "badminton", 8), booked("MS-CHOSEN", "pickleball", 19)]);
    render(<GamesPage hostOnly />);
    await settle();
    expect((screen.getByLabelText("Booking") as HTMLSelectElement).value).toBe("MS-CHOSEN");
    expect(screen.getByTestId("host-selected-booking").textContent).toContain("Selected booking");
  });
});

describe("discovery partial failure", () => {
  it("does not mistake a failed shared-game lookup for an invalid invitation", async () => {
    window.history.replaceState(null, "", "/games?game=77&link=secret");
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    routes["/api/games/77"] = { status: 503, body: {} };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("discovery-load-error")).toBeTruthy();
    expect(screen.queryByTestId("shared-missing")).toBeNull();
    routes["/api/games/77"] = { body: { game: game({ id: 77 }) } };
    await act(async () => fireEvent.click(within(screen.getByTestId("discovery-load-error")).getByRole("button")));
    await settle();
    expect(screen.getByTestId("shared-game")).toBeTruthy();
    expect(screen.queryByTestId("discovery-load-error")).toBeNull();
  });
});
