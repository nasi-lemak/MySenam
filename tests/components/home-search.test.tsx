// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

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
  replace.mockReset();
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
    // A guest starts on all activities in every way in, never on the most popular one (decision D-2).
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
    expect(screen.getByRole("option", { name: "All activities" })).toBeTruthy();
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
    await act(async () => void fireEvent.click(mode(/Book a venue/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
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
    // Walking in says admission is the venue's to give; all activities until one is chosen.
    await act(async () => void fireEvent.click(mode(/Drop in/)));
    expect((screen.getByLabelText("Activity") as HTMLSelectElement).value).toBe("");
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

  it("stacks the ways in one to a row on a narrow phone in Tamil, where their names are long", async () => {
    render(
      <LanguageProvider locale="ta">
        <HomeSearch offers={all} start={{}} />
      </LanguageProvider>
    );
    await act(async () => {});
    const grid = screen.getByTestId("home-modes").className;
    expect(grid).toMatch(/(^| )grid-cols-1( |$)/);
    expect(grid).toMatch(/min-\[420px\]:grid-cols-2/);
    cleanup();
    await show();
    expect(screen.getByTestId("home-modes").className).not.toMatch(/(^| )grid-cols-1( |$)/);
  });

  it("with three ways in, puts each icon above its label on a phone, so no word breaks in the middle", async () => {
    await show(all.slice(0, 3));
    const tile = screen.getByTestId("home-mode-venue").className;
    expect(tile).toMatch(/(^| )flex-col( |$)/);
    expect(tile).toMatch(/sm:flex-row/);
    cleanup();
    await show();
    expect(screen.getByTestId("home-mode-venue").className).not.toMatch(/(^| )flex-col( |$)/);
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
  it("hands a court search over with the activity, day and time of day chosen", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "badminton" } });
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
    // On all activities a court search could only ask for one on the next page, below its form (B309): asked here, and
    // nothing is searched until one is chosen.
    await act(async () => void fireEvent.click(go()));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Choose an activity to search for a free time.");
    expect(document.activeElement).toBe(screen.getByLabelText("Activity"));
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "badminton" } });
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => void fireEvent.click(go()));
    // The phone's position to about a kilometre: an address passed on does not say exactly where its sender stood.
    expect(push.mock.calls[0][0]).toContain("near=3.10%2C101.60&km=10");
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

  it("has the page drawn again for a change of activity, scoping it, and only rewrites the address for anything else", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "futsal" } });
    await act(async () => {});
    expect(replace).toHaveBeenCalledWith("/?sport=futsal", { scroll: false });
    // What the router would have done.
    window.history.replaceState(null, "", "/?sport=futsal");
    replace.mockReset();
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "evening" } });
    await act(async () => {});
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps a chosen length in the address, and opens More options on it again", async () => {
    window.history.replaceState(null, "", "/?sport=badminton&minutes=90");
    await show();
    expect(screen.getByRole("button", { name: "Fewer options" }).getAttribute("aria-expanded")).toBe("true");
    expect((screen.getByLabelText("How long") as HTMLSelectElement).value).toBe("90");
    await act(async () => void fireEvent.click(go()));
    expect(push.mock.calls[0][0]).toContain("minutes=90");
  });

  it("starts where the last search here left off, unless the address says otherwise", async () => {
    await show();
    await act(async () => void fireEvent.click(mode(/Drop in/)));
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "gym" } });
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

  it("starts on it, shown as chosen, in every way in that offers it, without writing it into the address", async () => {
    await show(all, {}, "futsal");
    expect(sport()).toBe("futsal");
    expect(new URLSearchParams(window.location.search).get("sport")).toBeNull();
    await act(async () => void fireEvent.click(mode(/Find a game/)));
    expect(sport()).toBe("futsal");
    // Classes here are yoga only: all activities, and the usual one again where it is offered.
    await act(async () => void fireEvent.click(mode(/Join a class/)));
    expect(sport()).toBe("");
    await act(async () => void fireEvent.click(mode(/Book a venue/)));
    expect(sport()).toBe("futsal");
  });

  it("gives way to all activities when they are chosen, written as sport=all", async () => {
    await show(all, {}, "futsal");
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "" } });
    await act(async () => {});
    expect(replace).toHaveBeenCalledWith("/?sport=all", { scroll: false });
    cleanup();
    window.history.replaceState(null, "", "/?sport=all");
    await show(all, {}, "futsal");
    expect(sport()).toBe("");
  });

  it("follows the page when one of its own links draws it for another activity, without writing the old one back", async () => {
    window.history.replaceState(null, "", "/?sport=badminton");
    const panel = (scope: string) => (
      <LanguageProvider locale="en">
        <HomeSearch offers={all} start={{}} usualSport="futsal" scope={scope} />
      </LanguageProvider>
    );
    const { rerender } = render(panel("badminton"));
    await act(async () => {});
    expect(sport()).toBe("badminton");
    // *Show all activities*: the server draws the page for all of them, at sport=all.
    window.history.replaceState(null, "", "/?sport=all");
    rerender(panel(""));
    await act(async () => {});
    expect(sport()).toBe("");
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "evening" } });
    await act(async () => {});
    expect(replace).not.toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).get("sport")).toBe("all");
  });

  it("gives way to an activity in the address, and is passed over where the search does not offer it", async () => {
    window.history.replaceState(null, "", "/?sport=badminton");
    await show(all, {}, "futsal");
    expect(sport()).toBe("badminton");
    cleanup();
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    await show(all, {}, "archery");
    expect(sport()).toBe("");
  });
});
