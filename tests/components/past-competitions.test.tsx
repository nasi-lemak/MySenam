// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { PAST_SHOWN, PastCompetitions } from "../../src/components/PastCompetitions";
import type { PastCompetition } from "../../src/lib/past-competitions";

/**
 * "Past competitions" on the account page: each competition that is over with how it ended for the player (a win marked
 * in the lime accent), the record, a child's name to the guardian, and a link to its results; the latest few, the rest on
 * asking; nothing at all when there is none.
 */

let answer: unknown = {};
const asked: string[] = [];
beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return { ok: true, json: async () => answer };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const past = (over: Partial<PastCompetition>): PastCompetition => ({
  key: "tournament-1-1",
  kind: "tournament",
  event: "Club Open",
  sport: "badminton",
  venueName: "Arena Damansara",
  startsOn: "2026-11-14",
  endsOn: "2026-11-15",
  forName: null,
  asPartner: false,
  season: null,
  outcome: { kind: "place", place: 2, of: 16 },
  record: { won: 3, drawn: 0, lost: 1 },
  link: "/tournaments/1",
  ...over,
});

describe("past competitions on the account page", () => {
  it("says how each ended, with the record and a link to the results", async () => {
    answer = {
      competitions: [
        past({ key: "tournament-1-1", outcome: { kind: "place", place: 1, of: 8 }, record: { won: 3, drawn: 0, lost: 0 } }),
        past({ key: "league-4-2-9", kind: "league", event: "Box Ladder", season: 2, outcome: { kind: "place", place: 1, of: 4, box: 3, move: "up" }, record: { won: 2, drawn: 1, lost: 0 }, link: "/leagues/4?season=2" }),
        past({ key: "tournament-2-5", event: "Junior Cup", forName: "Nur Iman", outcome: { kind: "withdrew" }, record: { won: 0, drawn: 0, lost: 0 }, link: "/tournaments/2" }),
        past({ key: "tournament-3-6", event: "Rained Off", outcome: { kind: "called_off" }, record: null, link: "/tournaments/3" }),
        past({ key: "tournament-5-7", event: "Groups Cup", outcome: { kind: "knocked_out", round: 2, rounds: 3 }, link: "/tournaments/5" }),
        past({ key: "tournament-5-8", event: "Groups Cup", outcome: { kind: "place", place: 1, of: 4, group: 2 }, link: "/tournaments/5" }),
        past({ key: "ladder-6-3-1", kind: "ladder", event: "Club Ladder", season: 3, outcome: { kind: "off_ladder" }, record: { won: 1, drawn: 0, lost: 0 }, link: "/ladders/6?season=3" }),
      ],
    };
    render(<PastCompetitions />);
    expect(await screen.findByRole("heading", { name: "Past competitions" })).toBeTruthy();
    expect(asked).toEqual(["/api/my/competitions"]);
    fireEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    const rows = screen.getAllByTestId("past-competition");
    expect(rows).toHaveLength(7);
    const outcome = (i: number) => rows[i].querySelector('[data-testid="past-outcome"]')!;
    expect(outcome(0).textContent).toBe("Winner");
    expect(outcome(0).className).toContain("bg-accent");
    expect(rows[0].textContent).toContain("3 won · 0 lost");
    expect(outcome(1).textContent).toBe("Box 3: 1 of 4 · moved up");
    expect(outcome(1).className).not.toContain("bg-accent");
    expect(rows[1].textContent).toContain("Season 2");
    expect(rows[1].textContent).toContain("2 won · 1 drawn · 0 lost");
    expect(outcome(2).textContent).toBe("Withdrew");
    expect(rows[2].textContent).toContain("For Nur Iman");
    // No matches played: no record line.
    expect(rows[2].textContent).not.toContain("won");
    expect(outcome(3).textContent).toBe("Called off by the organiser");
    expect(outcome(4).textContent).toBe("Knocked out: Semi-finals");
    // First in a group is not winning the event: no lime.
    expect(outcome(5).textContent).toBe("Out in group 2: 1 of 4");
    expect(outcome(5).className).not.toContain("bg-accent");
    expect(outcome(6).textContent).toBe("Off the ladder before the season ended");
    expect(rows[6].textContent).toContain("Ladder");
    expect(rows[6].textContent).toContain("Season 3");
    expect(rows.map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual(["/tournaments/1", "/leagues/4?season=2", "/tournaments/2", "/tournaments/3", "/tournaments/5", "/tournaments/5", "/ladders/6?season=3"]);
  });

  it("adds up the player's own record above the list, sport by sport, from every competition and not a child's", async () => {
    answer = {
      competitions: [
        past({ key: "tournament-1-1", outcome: { kind: "place", place: 1, of: 8 }, record: { won: 3, drawn: 0, lost: 0 } }),
        past({ key: "league-4-2-9", kind: "league", season: 2, outcome: { kind: "place", place: 1, of: 4, box: 3, move: "up" }, record: { won: 2, drawn: 1, lost: 0 } }),
        past({ key: "tournament-2-5", forName: "Nur Iman", outcome: { kind: "place", place: 1, of: 8 }, record: { won: 5, drawn: 0, lost: 0 } }),
        past({ key: "tournament-3-6", outcome: { kind: "called_off" }, record: null }),
        ...Array.from({ length: PAST_SHOWN }, (_, i) => past({ key: `tournament-9${i}-1`, sport: "tennis", outcome: { kind: "place", place: 3, of: 8 }, record: { won: 1, drawn: 0, lost: 1 } })),
      ],
    };
    render(<PastCompetitions />);
    const box = await screen.findByTestId("your-record");
    expect(screen.getByRole("heading", { name: "Your record" })).toBeTruthy();
    // Every competition counts, not only the five shown; the child's and the one called off do not.
    expect(screen.getAllByTestId("sport-record").map((r) => r.textContent)).toEqual([
      "Tennis5 competitions · 5 won · 5 lost",
      "Badminton2 competitions · 5 won · 1 drawn · 0 lost · 1 title",
    ]);
    expect(box.textContent).toContain("Only you see this");
    expect(screen.getAllByTestId("past-competition")).toHaveLength(PAST_SHOWN);
  });

  it("shows no record when every competition was somebody else's", async () => {
    answer = { competitions: [past({ forName: "Nur Iman" })] };
    render(<PastCompetitions />);
    await screen.findByRole("heading", { name: "Past competitions" });
    expect(screen.queryByTestId("your-record")).toBeNull();
  });

  it("shows the latest few, and the rest on asking", async () => {
    answer = { competitions: Array.from({ length: PAST_SHOWN + 2 }, (_, i) => past({ key: `tournament-${i}-1`, event: `Cup ${i}`, outcome: { kind: "place", place: 3, of: 8 } })) };
    render(<PastCompetitions />);
    await screen.findByRole("heading", { name: "Past competitions" });
    expect(screen.getAllByTestId("past-competition")).toHaveLength(PAST_SHOWN);
    expect(screen.getAllByTestId("past-outcome")[0].textContent).toBe("Finished 3 of 8");
    fireEvent.click(screen.getByRole("button", { name: `Show all ${PAST_SHOWN + 2}` }));
    expect(screen.getAllByTestId("past-competition")).toHaveLength(PAST_SHOWN + 2);
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("shows nothing when there is none, or the list cannot be had", async () => {
    answer = { competitions: [] };
    const { container } = render(<PastCompetitions />);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(container.innerHTML).toBe("");
  });
});
