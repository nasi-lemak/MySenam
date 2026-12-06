// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "41" }) }));

import TournamentPage from "../../src/app/tournaments/[id]/page";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * Decision D7 (6 December 2026), an unchanged rule said where an entry's fee is shown: an entry holds its place while its fee
 * is owed. Said beside an unpaid fee, not once it is paid, and the page's format line is the shared one.
 */

const cup = {
  id: 41,
  venueId: 1,
  venueName: "Arena Damansara",
  area: "Damansara",
  name: "Open Singles",
  sport: "badminton",
  format: "groups",
  teamSize: 1,
  entryKind: "player",
  roster: null,
  template: "racket_best_of_3",
  category: "open",
  level: null,
  entryFee: 20,
  maxEntries: 16,
  groupSize: 4,
  advance: 2,
  startsOn: "2026-12-19",
  endsOn: "2026-12-19",
  startMin: 540,
  endMin: 1080,
  startHour: 9,
  endHour: 18,
  matchMinutes: 30,
  description: null,
  status: "open",
  courtIds: [7],
  entered: 1,
  waitlisted: 0,
  payOnline: true,
  rules: DEFAULT_RULES,
  competition: null,
  entriesCloseOn: null,
  ageRange: null,
  membersOnly: false,
  resultsBy: "staff",
  entries: [],
  matches: [],
  groups: [],
  corrections: [],
  issues: [],
  performance: null,
};

let paid = false;
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        tournament: cup,
        mine: { id: 3, name: "Aina", status: "entered", seed: null, paid, out: null, entryMark: null, checkedIn: false, fee: 20 },
        managed: [],
        people: [],
        signedIn: true,
      }),
    }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("an entry whose fee is owed", () => {
  it("says the place is held while the fee is owed, beside the way to pay", async () => {
    paid = false;
    render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: /Pay my/ })).toBeTruthy();
    expect(screen.getByText("Your place is held while the fee is owed.")).toBeTruthy();
    expect(screen.getByText(/Groups, then knockout/)).toBeTruthy();
  });

  it("says nothing of it once the fee is paid", async () => {
    paid = true;
    render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByText("Entry paid")).toBeTruthy();
    expect(screen.queryByText("Your place is held while the fee is owed.")).toBeNull();
  });
});
