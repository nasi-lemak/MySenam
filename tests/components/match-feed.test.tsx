// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { MyMatches } from "../../src/components/MyMatches";
import type { MyMatch } from "../../src/lib/my-matches";

/**
 * *Subscribe in your calendar* under *Your matches* on the account page (lib/match-feed.ts): makes or shows the account's
 * own feed address, with *Copy*, the warning that anybody with it sees these matches, until when it works, and *Stop
 * this address*; a lapsed one is made again; shown while an address is live even with no match to list, so it can be
 * stopped.
 */

const URL_ = "https://book.example.my/api/match-calendar/abcdefghijklmnopqrstuvwxyz012345.ics";
const OFF = { url: null, on: false, madeAt: null, expiresAt: null, lapsed: false };
const ON = { url: URL_, on: true, madeAt: "2026-11-22T00:00:00.000Z", expiresAt: "2027-11-22T00:00:00.000Z", lapsed: false };

let matches: MyMatch[] = [];
let feed: Record<string, unknown> = OFF;
const calls: { url: string; method: string }[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (url === "/api/my/matches") return { ok: true, json: async () => ({ matches }) };
      if (method === "POST") feed = ON;
      if (method === "DELETE") feed = OFF;
      return { ok: true, json: async () => feed };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const match: MyMatch = {
  key: "tournament-12", kind: "tournament", event: "Club Open", venueName: "Arena Damansara", timeZone: "Asia/Kuala_Lumpur", forName: null, asPartner: false,
  opponent: "Aina L.", date: "2026-12-05", startMin: 19 * 60, minutes: 45, court: "Court 2", action: { kind: "play" }, link: "/tournaments/3#match-12",
};

describe("subscribing to your matches in a calendar", () => {
  it("makes the address on asking, copies it, warns who can see it, and stops it", async () => {
    matches = [match];
    feed = OFF;
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<MyMatches />);
    await act(async () => {});
    expect(screen.queryByLabelText("Your calendar address")).toBeNull();

    await act(async () => fireEvent.click(screen.getByText("Subscribe in your calendar")));
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/my/matches/feed", method: "POST" }]);
    expect((screen.getByLabelText("Your calendar address") as HTMLInputElement).value).toBe(URL_);
    expect(screen.getByTestId("match-feed").textContent).toContain("Anybody with this address sees these matches");
    expect(screen.getByTestId("match-feed").textContent).toContain("Works until");

    await act(async () => fireEvent.click(screen.getByText("Copy")));
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(screen.getByText("Copied")).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByText("Stop this address")));
    expect(calls.filter((c) => c.method === "DELETE")).toEqual([{ url: "/api/my/matches/feed", method: "DELETE" }]);
    expect(screen.queryByLabelText("Your calendar address")).toBeNull();
    expect(screen.getByTestId("match-feed").textContent).toContain("The address is stopped");
    expect(screen.getByText("Subscribe in your calendar")).toBeTruthy();
  });

  it("shows a live address at once, even with no match to list, so it can be stopped", async () => {
    matches = [];
    feed = ON;
    render(<MyMatches />);
    await act(async () => {});
    expect(screen.queryAllByTestId("my-match")).toHaveLength(0);
    expect((screen.getByLabelText("Your calendar address") as HTMLInputElement).value).toBe(URL_);
    expect(screen.getByText("Stop this address")).toBeTruthy();
  });

  it("says a lapsed address has lapsed and offers a new one", async () => {
    matches = [match];
    feed = { ...ON, url: null, lapsed: true };
    render(<MyMatches />);
    await act(async () => {});
    expect(screen.getByTestId("match-feed").textContent).toContain("Your calendar address has lapsed");
    await act(async () => fireEvent.click(screen.getByText("Make a new address")));
    expect((screen.getByLabelText("Your calendar address") as HTMLInputElement).value).toBe(URL_);
  });

  it("shows nothing with no match and no address", async () => {
    matches = [];
    feed = OFF;
    const { container } = render(<MyMatches />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });
});
