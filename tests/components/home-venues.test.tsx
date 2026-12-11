// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { VenueCard } from "../../src/components/home/VenueCard";
import { withPanel } from "../../src/components/home/HomeLink";
import { ClassCards, GameCards, viewerStatus } from "../../src/components/home/HomeDiscovery";
import type { ClassSession } from "../../src/lib/types";
import { translator } from "../../src/lib/i18n";
import type { OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The front page's venue list and games (docs/features/discovery.md#the-front-page): each venue card prices each
 * activity in its own unit and counts resources by their own nouns (decision D-3), or only the activity the page is
 * about; the list's links keep the search panel's choices; a game card says where a signed-in viewer stands.
 */

const t = translator("en");
afterEach(cleanup);

const base = { venueId: 7, activities: [], capacity: 1, setting: "indoor", floodlit: false, surface: null, aircon: false, noun: null, perPlayer: false, flatRate: false, classesOnly: false };
const court = (id: number, sport: string, rate: number, more: Record<string, unknown> = {}) => ({ ...base, id, name: `R${id}`, sport, offPeakRate: rate, peakRate: rate, ...more });
/** Each row of a card's prices as "what | price". */
const rowsOf = () =>
  within(screen.getByTestId("venue-card-prices"))
    .getAllByRole("listitem")
    .map((r) => {
      const price = r.querySelector(":scope > .text-right");
      return price ? `${r.firstElementChild?.textContent?.trim()} | ${price.textContent?.trim()}` : r.textContent?.trim();
    });
const venue = (courts: unknown[]) => ({ id: 7, name: "Laman Sukan", area: "Ipoh", access: "public", amenities: [], courts }) as never;

const SPORTS_CENTRE = [
  court(1, "badminton", 12, { peakRate: 18 }),
  court(2, "badminton", 12, { peakRate: 18 }),
  court(3, "swimming", 4, { capacity: 4 }),
  court(4, "futsal", 80),
  court(5, "gym", 8, { capacity: 30, perPlayer: true }),
];

describe("a venue card", () => {
  it("prices each activity in its own unit, never one lowest price across them, and counts what it has", () => {
    render(<VenueCard t={t} venue={venue(SPORTS_CENTRE)} href="/venue/7" />);
    // With no date or time asked, each is its lowest configured rate, said as a starting price (B141).
    expect(rowsOf()).toEqual(["Badminton | From RM12 a court-hour", "Futsal | From RM80 a court-hour", "Swimming | From RM4 a person an hour", "+ Gym"]);
    expect(screen.getByTestId("venue-card-resources").textContent).toBe("3 courts · 1 lane · 1 floor");
    // The lowest of them all (RM4, a person's) is never said as a court's price.
    expect(screen.getByTestId("venue-card-7").textContent).not.toMatch(/RM4 a court/);
  });

  it("with no date or time, always says a starting price, From, in the activity's unit, in every language (B141, the owner's decision)", () => {
    // Futsal costs RM80 at every time, the pool RM4 a person: each still a starting price, since the time, length and
    // the venue's pricing rules decide what a booking costs.
    const courts = [court(1, "futsal", 80), court(2, "swimming", 4, { capacity: 4 })];
    const prices = () => within(screen.getByTestId("venue-card-prices")).getAllByRole("listitem").map((r) => r.querySelector(":scope > .text-right")?.textContent?.trim());
    const said = {
      en: ["From RM80 a court-hour", "From RM4 a person an hour"],
      ms: ["Dari RM80 sejam bagi setiap gelanggang", "Dari RM4 seorang sejam"],
      zh: ["每场地每小时 RM80 起", "每人每小时 RM4 起"],
      ta: ["கோர்ட் ஒன்றுக்கு மணிக்கு RM80 முதல்", "ஒருவருக்கு மணிக்கு RM4 முதல்"],
    } as const;
    for (const [locale, expected] of Object.entries(said)) {
      render(<VenueCard t={translator(locale as keyof typeof said)} venue={venue(courts)} href="/venue/7" />);
      expect(prices()).toEqual(expected);
      cleanup();
    }
  });

  it("with an activity chosen for the page, shows only it, with its count", () => {
    render(<VenueCard t={t} venue={venue(SPORTS_CENTRE)} href="/venue/7?sport=swimming" sport="swimming" />);
    expect(rowsOf()).toEqual(["Swimming · 1 lane | From RM4 a person an hour"]);
    expect(screen.queryByTestId("venue-card-resources")).toBeNull();
    expect(screen.getByTestId("venue-card-7").getAttribute("href")).toBe("/venue/7?sport=swimming");
  });

  it("says an activity sold here only as classes is classes, with no hourly price", () => {
    render(<VenueCard t={t} venue={venue([court(1, "badminton", 12), court(2, "yoga", 50, { classesOnly: true })])} href="/venue/7" sport="yoga" />);
    expect(screen.getByTestId("venue-card-prices").textContent?.trim()).toBe("Yoga · Classes");
    cleanup();
    // With all activities: named after the priced ones, never given a price.
    render(<VenueCard t={t} venue={venue([court(1, "badminton", 12), court(2, "yoga", 50, { classesOnly: true })])} href="/venue/7" />);
    expect(rowsOf()).toEqual(["Badminton | From RM12 a court-hour", "Yoga · Classes"]);
  });
});

describe("a class card on the front page (B141)", () => {
  it("says the class's own fee, a place for one person, never a court's rate", () => {
    const session = {
      id: 9, courtId: 1, courtName: "Court 1", venueId: 7, venueName: "Laman Sukan", venueArea: "Ipoh", sport: "badminton", name: "Juniors",
      instructor: "Coach Lim", date: addDays(todayISO(), 2), startMin: 600, endMin: 660, startHour: 10, endHour: 11, capacity: 8, price: 35,
      status: "scheduled", seriesCode: null, enrolled: 2, who: "anyone",
    } as ClassSession;
    render(<ClassCards t={t} classes={[session, { ...session, id: 10, price: 0 }]} />);
    expect(screen.getAllByTestId("class-price").map((p) => p.textContent?.trim())).toEqual(["RM35 a person", "Free"]);
  });
});

describe("the venue list's links", () => {
  it("keep the panel's choices as the address has them now, the activity left to the server", () => {
    expect(withPanel("/?area=Ipoh&sport=futsal", "?for=game&date=2026-12-12&level=beginner&sport=all")).toBe("/?area=Ipoh&sport=futsal&for=game&date=2026-12-12&level=beginner");
    expect(withPanel("/?area=Ipoh&time=evening&minutes=90", "?area=Ipoh")).toBe("/?area=Ipoh");
    expect(withPanel("/?page=2", "?time=morning&minutes=120")).toBe("/?page=2&time=morning&minutes=120");
  });
});

describe("a game card for somebody signed in", () => {
  const day = addDays(todayISO(), 3);
  const game = (over: Partial<OpenGame>): OpenGame =>
    ({
      id: 12, bookingId: 70, bookingCode: "MS-HOST1", hostId: 5, hostName: "Aina", hostLevel: "intermediate", venueId: 7, venueName: "Laman Sukan",
      area: "Ipoh", timeZone: "Asia/Kuala_Lumpur", courtName: "Court 2", sport: "badminton", date: day, startHour: 20, endHour: 22,
      level: "intermediate", who: "anyone", spots: 3, joined: 1, held: 0, waiting: 0, visibility: "public", waitlist: true, intensity: "casual",
      adultsOnly: false, seriesId: null, share: 12.5, autoAccept: false, note: null, status: "open", payOnline: true, ...over,
    }) as OpenGame;
  const mine = (status: string) => ({ mine: { playerId: 1, status, paid: false, expiresAt: null } }) as Partial<OpenGame>;

  it("says where they stand instead of Join", () => {
    expect(viewerStatus(t, game({ yours: true }))).toEqual({ tone: "info", text: "Your game" });
    expect(viewerStatus(t, game(mine("accepted")))).toEqual({ tone: "success", text: "You're in" });
    expect(viewerStatus(t, game(mine("requested")))).toEqual({ tone: "warning", text: "Asked: waiting for Aina" });
    expect(viewerStatus(t, game(mine("waitlisted")))?.tone).toBe("warning");
    expect(viewerStatus(t, game({}))).toBeNull();
    render(<GameCards t={t} games={[game(mine("accepted")), game({ id: 13 })]} />);
    expect(screen.getByTestId("game-action-12").textContent).toBe("You're in");
    expect(screen.getByTestId("game-action-13").textContent).toBe("Ask to join →");
  });
});
