// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import SearchClient from "../../src/app/search/SearchClient";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Search follows how an activity is sold (docs/features/discovery.md#walk-in-or-a-time-and-how-many):
 * where somewhere lets people walk in, a choice between walking in and booking
 * a time, walking in first for an activity usually sold that way, with no
 * time or length asked; where one booking counts people, how many, sent to the
 * search, said beside the price and carried to the venue's form.
 */

const DATE = addDays(todayISO(), 1);
const FLOOR = { id: 31, venueId: 9, name: "Gym Floor", sport: "gym", offPeakRate: 10, peakRate: 10, capacity: 10, activities: [] };
const venue = { id: 9, name: "Booked Floor", area: "Shah Alam", amenities: [], access: "public" };
const timed = (people: number) => ({
  venue,
  court: FLOOR,
  startMin: 600,
  endMin: 660,
  startHour: 10,
  endHour: 11,
  totalPrice: 10 * people,
  alsoFree: 0,
  pricesVary: false,
  needs: null,
  groups: [],
  ...(people > 1 ? { forPeople: people } : {}),
});
const WALK_IN = { venue: { id: 4, name: "Lift Gym", area: "Shah Alam", access: "public" }, sport: "gym", names: ["Gym Floor"], openMin: 360, closeMin: 1320, price: 8, selfCheckIn: true, level: "quiet" };

let walkIns: unknown[];
let counted: boolean;
let asked: URLSearchParams[];

beforeEach(() => {
  asked = [];
  walkIns = [WALK_IN];
  counted = true;
  window.history.replaceState(null, "", "/search");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const q = new URLSearchParams(url.split("?")[1]);
      asked.push(q);
      const people = Number(q.get("people") ?? 1);
      return { ok: true, json: async () => ({ date: DATE, sport: q.get("sport"), people, results: [timed(people)], walkIns, counted, areas: ["Shah Alam"], covers: {}, needsArea: false }) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};

describe("walking in or booking a time", () => {
  it("opens on walking in for a gym, asks no time or length, and says the hours, the price at the desk and how full it is", async () => {
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE }} />);
    await settle();
    expect(screen.getByRole("button", { name: "Walk in" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("group", { name: "Time" })).toBeNull();
    expect(screen.queryByLabelText("For")).toBeNull();
    expect(screen.queryByRole("group", { name: "People" })).toBeNull();
    const card = within(screen.getByTestId("walk-ins")).getByRole("listitem");
    expect(card.textContent).toContain("Lift Gym");
    expect(card.textContent).toContain("Open 6:00 AM–10:00 PM");
    expect(card.textContent).toContain("RM8");
    expect(card.textContent).toContain("at the desk");
    expect(card.textContent).toContain("Right now: Quiet");
    expect(within(card).getByRole("link", { name: "How to get in" }).getAttribute("href")).toBe(`/venue/4?date=${DATE}&sport=gym&via=marketplace#entry`);
  });

  it("shows a day pass the venue sells online beside walking in, how it differs, and links to buying it on the venue's page (item 38)", async () => {
    const cheapest = { productId: 12, name: "Day Pass", price: 25, validDays: 30 };
    walkIns = [{ ...WALK_IN, dayPass: cheapest, dayPasses: [cheapest, { productId: 13, name: "Today Pass", price: 30, validDays: 1 }] }, { ...WALK_IN, venue: { ...WALK_IN.venue, id: 5, name: "No Pass Gym" } }];
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE }} />);
    await settle();
    const offer = screen.getByTestId("walk-in-day-pass-4");
    expect(offer.textContent).toContain("Day pass: Day Pass, RM25");
    expect(offer.textContent).toContain("in and out all day on the day you first use it, within 30 days");
    expect(offer.textContent).toContain("A walk-in is one entry, paid at the desk.");
    expect(within(offer).getByRole("link", { name: "Buy a day pass: Day Pass" }).getAttribute("href")).toBe("/venue/4?pass=12&via=marketplace#passes");
    expect(offer.textContent).toContain("Day pass: Today Pass, RM30");
    expect(offer.textContent).toContain("on the day you buy it");
    expect(within(offer).getByRole("link", { name: "Buy a day pass: Today Pass" }).getAttribute("href")).toBe("/venue/4?pass=13&via=marketplace#passes");
    expect(screen.queryByTestId("walk-in-day-pass-5")).toBeNull();
  });

  it("books a time when asked, with the times back, and keeps the choice in the address", async () => {
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE }} />);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Book a time" })));
    await settle();
    expect(screen.queryByTestId("walk-ins")).toBeNull();
    expect(screen.getByRole("link", { name: /^Book 10:00 AM/ })).toBeTruthy();
    expect(screen.getByLabelText("For")).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("way")).toBe("times");
  });

  it("shows no choice where nowhere lets people walk in, only the times", async () => {
    walkIns = [];
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE }} />);
    await settle();
    expect(screen.queryByRole("button", { name: "Walk in" })).toBeNull();
    expect(screen.getByRole("link", { name: /^Book 10:00 AM/ })).toBeTruthy();
  });
});

describe("how many people", () => {
  it("asks room for that many, prices them together, and carries the count to the venue's form", async () => {
    walkIns = [];
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE }} />);
    await settle();
    const group = screen.getByRole("group", { name: "People" });
    expect(within(group).getByTestId("search-people").textContent).toBe("1");
    expect((within(group).getByRole("button", { name: "One fewer" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fireEvent.click(within(group).getByRole("button", { name: "One more" })));
    await act(async () => fireEvent.click(within(group).getByRole("button", { name: "One more" })));
    await settle();
    expect(asked.at(-1)!.get("people")).toBe("3");
    // The time's price is for all of them, said so on its chip.
    const chip = screen.getByRole("link", { name: /^Book 10:00 AM/ });
    expect(chip.textContent).toContain("RM30 for 3");
    expect(chip.getAttribute("href")).toContain("&places=3");
    expect(new URLSearchParams(window.location.search).get("people")).toBe("3");
  });

  it("starts from the count the address holds", async () => {
    walkIns = [];
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE, people: 4 }} />);
    await settle();
    expect(asked.at(-1)!.get("people")).toBe("4");
    expect(screen.getByTestId("search-people").textContent).toBe("4");
  });

  it("asks nothing where one booking counts nobody: a court held whole", async () => {
    walkIns = [];
    counted = false;
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, people: 4 }} />);
    await settle();
    expect(screen.queryByRole("group", { name: "People" })).toBeNull();
    expect(asked.at(-1)!.get("people")).toBeNull();
  });
});

describe("equipment for hire", () => {
  it("is a filter chip like the other facilities, sent to the search and kept in the address", async () => {
    walkIns = [];
    counted = false;
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    const chip = screen.getByRole("button", { name: /Equipment for hire/ });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    await act(async () => fireEvent.click(chip));
    await settle();
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(asked.at(-1)!.get("has")).toBe("equipment_rental");
    expect(new URLSearchParams(window.location.search).get("has")).toBe("equipment_rental");
  });

  it("starts on when the address asks for it", async () => {
    walkIns = [];
    counted = false;
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, has: ["equipment_rental"] }} />);
    await settle();
    expect(screen.getByRole("button", { name: /Equipment for hire/ }).getAttribute("aria-pressed")).toBe("true");
    expect(asked.at(-1)!.get("has")).toBe("equipment_rental");
  });
});
