// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

import { HomeSearch } from "../../src/app/HomeSearch";
import { LanguageProvider } from "../../src/components/Language";
import type { HomeChoice, HomeModeOffer } from "../../src/lib/home-modes";
import { addRecent, clearRecent, readRecent, RECENT_KEY, RECENT_MAX, recentKey, removeRecent } from "../../src/lib/recent-searches";

/**
 * The front page's recent searches (docs/features/discovery.md#recent-searches, src/lib/recent-searches.ts): kept in
 * this browser only, a few, the newest first and each once; never the day or the phone's position; one taken off or
 * all of them; run again from today; a browser that keeps nothing shows none.
 */

const all: HomeModeOffer[] = [
  { mode: "venue", sports: ["badminton", "futsal"] },
  { mode: "class", sports: ["yoga"] },
  { mode: "game", sports: ["badminton", "futsal"] },
];

const choice = (over: Partial<HomeChoice> = {}): HomeChoice => ({ mode: "venue", sport: "badminton", date: "", time: "any", minutes: null, level: "", near: null, ...over });

const show = async (offers = all) => {
  render(
    <LanguageProvider locale="en">
      <HomeSearch offers={offers} start={{}} />
    </LanguageProvider>
  );
  await act(async () => {});
};
const go = () => screen.getByTestId("home-go");

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  document.body.focus();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  push.mockReset();
  replace.mockReset();
});

describe("what is kept", () => {
  it("is a few searches, the newest first and each once, without the day or the phone's position", () => {
    addRecent(choice({ date: "2026-12-20", time: "evening", near: { lat: 3.139, lng: 101.687, km: 10, where: "Bangsar" } }));
    addRecent(choice({ mode: "game", sport: "futsal", near: { lat: 3.1234567, lng: 101.7654321, km: 5, where: null } }));
    const kept = JSON.parse(window.localStorage.getItem(RECENT_KEY)!);
    expect(kept[0]).toEqual({ mode: "game", sport: "futsal", time: "any", minutes: null, level: "", place: { here: true, km: 5 } });
    expect(kept[1]).toEqual({ mode: "venue", sport: "badminton", time: "evening", minutes: null, level: "", place: { where: "Bangsar", lat: 3.139, lng: 101.687, km: 10 } });
    expect(window.localStorage.getItem(RECENT_KEY)).not.toContain("2026-12-20");
    expect(window.localStorage.getItem(RECENT_KEY)).not.toContain("3.123");
    // The same search again moves up, kept once.
    addRecent(choice({ time: "evening", near: { lat: 3.139, lng: 101.687, km: 10, where: "bangsar" } }));
    expect(readRecent().map((r) => r.mode)).toEqual(["venue", "game"]);
    for (const sport of ["a1", "a2", "a3", "a4", "a5", "a6"]) addRecent(choice({ sport }));
    expect(readRecent()).toHaveLength(RECENT_MAX);
    expect(readRecent()[0].sport).toBe("a6");
  });

  it("forgets one or all, and reads nothing it does not understand", () => {
    addRecent(choice({ sport: "badminton" }));
    addRecent(choice({ sport: "futsal" }));
    expect(removeRecent(recentKey(readRecent()[0])).map((r) => r.sport)).toEqual(["badminton"]);
    clearRecent();
    expect(window.localStorage.getItem(RECENT_KEY)).toBeNull();
    window.localStorage.setItem(RECENT_KEY, JSON.stringify([{ mode: "venue", sport: "<script>", time: "any", minutes: null, level: "", place: null }, "x", { mode: "fly" }]));
    expect(readRecent()).toEqual([]);
    window.localStorage.setItem(RECENT_KEY, "{not json");
    expect(readRecent()).toEqual([]);
  });

  it("is nothing where the browser keeps nothing, and the page carries on", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readRecent()).toEqual([]);
    expect(addRecent(choice())).toHaveLength(1);
  });
});

describe("on the front page", () => {
  it("shows a search once made, runs it again from today, and takes one off or all of them", async () => {
    await show();
    expect(screen.queryByTestId("home-recent")).toBeNull();
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "futsal" } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "evening" } });
    await act(async () => void fireEvent.click(go()));
    const recent = screen.getByTestId("home-recent");
    expect(within(recent).getByRole("heading", { name: "Recent searches" })).toBeTruthy();
    expect(recent.textContent).toContain("Book a venue · Futsal · Evening");
    expect(recent.textContent).toContain("Kept on this device only, never in your account.");
    push.mockReset();
    await act(async () => void fireEvent.click(within(recent).getByRole("button", { name: "Book a venue · Futsal · Evening" })));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0]).toMatch(/^\/search\?sport=futsal&date=\d{4}-\d{2}-\d{2}&from=17&to=23$/);

    // A second search, then one taken off: the focus moves to the next one, never off the page.
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "badminton" } });
    await act(async () => void fireEvent.click(go()));
    expect(within(screen.getByTestId("home-recent")).getAllByRole("listitem")).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove Book a venue · Badminton · Evening from recent searches" }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(within(screen.getByTestId("home-recent")).getAllByRole("listitem")).toHaveLength(1);
    expect(document.activeElement?.textContent).toBe("Book a venue · Futsal · Evening");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByTestId("home-recent")).toBeNull();
    expect(readRecent()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByLabelText("Activity"));
  });

  it("refreshes chips after another tab clears them and when a cached page is restored", async () => {
    addRecent(choice());
    await show();
    expect(screen.getByTestId("home-recent")).toBeTruthy();
    clearRecent();
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: RECENT_KEY, newValue: null }));
    });
    expect(screen.queryByTestId("home-recent")).toBeNull();
    addRecent(choice({ sport: "futsal" }));
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(screen.getByTestId("home-recent").textContent).toContain("Futsal");
    clearRecent();
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: null })); });
    expect(screen.queryByTestId("home-recent")).toBeNull();
  });

  it("asks the phone again for a search made near it, and never shows one this page cannot run now", async () => {
    addRecent(choice({ mode: "game", sport: "futsal", near: { lat: 3.1, lng: 101.6, km: 10, where: null } }));
    addRecent(choice({ mode: "dropin", sport: "gym" }));
    addRecent(choice({ mode: "class", sport: "pilates" }));
    const ask = vi.fn((ok: (p: unknown) => void) => ok({ coords: { latitude: 3.2, longitude: 101.7 } }));
    vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition: ask } });
    await show();
    const recent = screen.getByTestId("home-recent");
    // No drop-in here now, and no pilates class: only the game is offered.
    expect(within(recent).getAllByRole("listitem")).toHaveLength(1);
    await act(async () => void fireEvent.click(within(recent).getByRole("button", { name: "Find a game · Futsal · near you" })));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/games?sport=futsal&near=3.20%2C101.70&km=10");
  });
});
