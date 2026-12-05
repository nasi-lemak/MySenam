// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { HomeSearch } from "../../src/app/HomeSearch";
import { LanguageProvider } from "../../src/components/Language";
import type { HomeModeOffer } from "../../src/lib/home-modes";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The front page's ways in and its search, one panel (ADR 0096, src/app/HomeSearch.tsx): choosing what to do changes
 * the fields in place, keeps what the new way has, writes the choices into the address and hands them to the page
 * that searches them.
 */

const all: HomeModeOffer[] = [
  { mode: "venue", sports: ["badminton", "futsal"] },
  { mode: "class", sports: ["yoga"] },
  { mode: "game", sports: ["badminton", "futsal"] },
  { mode: "dropin", sports: ["gym"] },
];

const show = async (offers = all, start = {}, usualSport?: string) => {
  render(
    <LanguageProvider locale="en">
      <HomeSearch offers={offers} start={start} usualSport={usualSport} />
    </LanguageProvider>
  );
  await act(async () => {});
};
const mode = (name: RegExp) => screen.getByRole("radio", { name });
const go = () => screen.getByTestId("home-go");

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("choosing what to do", () => {
  it("offers the four ways in as one choice, a court search first, each with its own search", async () => {
    await show();
    expect(screen.getByRole("radiogroup", { name: "What do you want to do?" })).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    expect(mode(/Book a venue/).getAttribute("aria-checked")).toBe("true");
    expect(go().textContent).toContain("Find available slots");
    expect(screen.getByLabelText("Time")).toBeTruthy();
    expect(screen.queryByLabelText("Level")).toBeNull();
  });

  it("changes the fields in place, keeping the activity where the new way has it", async () => {
    await show();
    // The court search's own default is not carried over: a game of any activity, unless one is chosen.
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
    await act(async () => void fireEvent.click(mode(/Book a venue/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("badminton");
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "futsal" } });
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    expect(mode(/Find a game/).getAttribute("aria-checked")).toBe("true");
    expect(go().textContent).toContain("Find games");
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("futsal");
    expect(screen.getByLabelText("Level")).toBeTruthy();
    expect(screen.queryByLabelText("Time")).toBeNull();
    // Classes here are yoga only: futsal goes, any activity takes its place.
    await act(async () => void fireEvent.click(mode(/Join a class/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
    expect(go().textContent).toContain("Find classes");
    // Walking in is always for one activity, and says admission is the venue's to give.
    await act(async () => void fireEvent.click(mode(/Drop in/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("gym");
    expect(screen.getByText(/decides on the day whether there is room/)).toBeTruthy();
  });

  it("moves with the arrow keys, the chosen way the only tab stop", async () => {
    await show();
    expect(mode(/Book a venue/).tabIndex).toBe(0);
    expect(mode(/Join a class/).tabIndex).toBe(-1);
    await act(async () => void fireEvent.keyDown(mode(/Book a venue/), { key: "ArrowRight" }));
    expect(mode(/Join a class/).getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(mode(/Join a class/));
    await act(async () => void fireEvent.keyDown(mode(/Join a class/), { key: "ArrowLeft" }));
    await act(async () => void fireEvent.keyDown(mode(/Book a venue/), { key: "ArrowLeft" }));
    expect(mode(/Drop in/).getAttribute("aria-checked")).toBe("true");
  });

  it("offers only the ways in there are, and no choice at all where there is one", async () => {
    await show(all.slice(0, 3));
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.queryByRole("radio", { name: /Drop in/ })).toBeNull();
    cleanup();
    await show(all.slice(0, 1));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(go().textContent).toContain("Find available slots");
  });
});

describe("searching", () => {
  it("hands a court search over with the day and time of day chosen", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("When"), { target: { value: addDays(todayISO(), 1) } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "evening" } });
    await act(async () => void fireEvent.click(go()));
    expect(push).toHaveBeenCalledWith(`/search?sport=badminton&date=${addDays(todayISO(), 1)}&from=17&to=23`);
  });

  it("looks a typed place up and searches around it; a place not found says so and goes nowhere", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("Bangsar") ? { found: { lat: 3.13, lng: 101.67 } } : { found: null }) }))
    );
    await show();
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    fireEvent.change(screen.getByLabelText("Where"), { target: { value: "Nowhere" } });
    await act(async () => void fireEvent.click(go()));
    expect(screen.getByRole("alert").textContent).toBe("We couldn't find that place.");
    expect(push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Where"), { target: { value: "Bangsar" } });
    await act(async () => void fireEvent.click(go()));
    expect(push).toHaveBeenCalledWith("/games?near=3.13000%2C101.67000&km=10&where=Bangsar");
  });

  it("says when the phone will not tell where it is, and a place can be typed instead", async () => {
    vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() } });
    await show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Near me" })));
    expect(screen.getByRole("status").textContent).toContain("Type a place instead");
    expect(screen.getByLabelText("Where")).toBeTruthy();
  });

  it("searches near the phone once it says where it is, and lets that go", async () => {
    vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: 3.1, longitude: 101.6 } }) } });
    await show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Near me" })));
    expect(screen.getByTestId("home-near-you").textContent).toBe("Near you");
    await act(async () => void fireEvent.click(go()));
    expect(push.mock.calls[0][0]).toContain("near=3.10000%2C101.60000&km=10");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Search anywhere instead" })));
    expect(screen.queryByTestId("home-near-you")).toBeNull();
  });
});

describe("the address and this browser's memory", () => {
  it("writes the choices into the address as they change, and starts from it", async () => {
    window.history.replaceState(null, "", "/?area=Bangsar");
    await show();
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "beginner" } });
    await act(async () => {});
    const q = new URLSearchParams(window.location.search);
    expect([q.get("for"), q.get("sport"), q.get("level"), q.get("area")]).toEqual(["game", null, "beginner", "Bangsar"]);
    cleanup();
    await show();
    expect(mode(/Find a game/).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("Level") as HTMLSelectElement).value).toBe("beginner");
  });

  it("starts where the last search here left off, unless the address says otherwise", async () => {
    await show();
    await act(async () => void fireEvent.click(mode(/Drop in/)));
    await act(async () => void fireEvent.click(go()));
    expect(push).toHaveBeenCalledWith(`/search?sport=gym&date=${todayISO()}&way=walkIn`);
    cleanup();
    window.history.replaceState(null, "", "/");
    await show();
    expect(mode(/Drop in/).getAttribute("aria-checked")).toBe("true");
    cleanup();
    window.history.replaceState(null, "", "/?for=class");
    await show();
    expect(mode(/Join a class/).getAttribute("aria-checked")).toBe("true");
  });
});

describe("a signed-in customer's usual activity", () => {
  const sport = () => (screen.getByLabelText("Activity") as HTMLSelectElement).value;

  it("starts the court search on it rather than the most popular, without writing it into the address or carrying it to a game", async () => {
    await show(all, {}, "futsal");
    expect(sport()).toBe("futsal");
    expect(new URLSearchParams(window.location.search).get("sport")).toBeNull();
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    expect(sport()).toBe("");
    await act(async () => void fireEvent.click(mode(/Book a venue/)));
    expect(sport()).toBe("futsal");
  });

  it("gives way to an activity in the address, and is passed over where the search does not offer it", async () => {
    window.history.replaceState(null, "", "/?sport=badminton");
    await show(all, {}, "futsal");
    expect(sport()).toBe("badminton");
    cleanup();
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    await show(all, {}, "archery");
    expect(sport()).toBe("badminton");
  });
});
