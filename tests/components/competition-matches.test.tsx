// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const params = { id: "5" };
vi.mock("next/navigation", () => ({ useParams: () => params }));

import { MyMatches } from "../../src/components/MyMatches";
import LeaguePage from "../../src/app/leagues/[id]/page";
import TournamentPage from "../../src/app/tournaments/[id]/page";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";
import type { MyMatch } from "../../src/lib/my-matches";

/**
 * The screens of the competition changes: "Your matches" on the account page (each with what is waiting and a calendar
 * file), a league's result form hinting the sport's own score, its match rows anchored for the emails' links, and a pair's
 * entry inviting its partner by email.
 */

let answer: unknown = {};
const posts: { url: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  posts.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") posts.push({ url, body: JSON.parse(init.body ?? "{}") });
      return { ok: true, json: async () => answer };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const match = (over: Partial<MyMatch>): MyMatch => ({
  key: "tournament-12",
  kind: "tournament",
  event: "Club Open",
  venueName: "Arena Damansara",
  timeZone: "Asia/Kuala_Lumpur",
  forName: null,
  asPartner: false,
  opponent: "Aina L.",
  date: "2026-12-05",
  startMin: 19 * 60,
  minutes: 45,
  court: "Court 2",
  action: { kind: "play" },
  link: "/tournaments/3#match-12",
  ...over,
});

describe("your matches on the account page", () => {
  it("lists each match with what waits on it, a link to it and, once timed, a calendar file", async () => {
    answer = {
      matches: [
        match({}),
        match({ key: "league-4", kind: "league", event: "Box League", opponent: "Box Bala", date: null, startMin: null, minutes: null, court: null, action: { kind: "confirm", by: "2026-12-08" }, link: "/leagues/2#match-4", forName: "Alya" }),
      ],
    };
    const blobs: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:fake"), revokeObjectURL: vi.fn() }));
    render(<MyMatches />);
    await act(async () => {});
    expect(screen.getByText("Your matches")).toBeTruthy();
    const rows = screen.getAllByTestId("my-match");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("v Aina L.");
    expect(rows[0].textContent).toContain("Court 2");
    expect(rows[0].textContent).toContain("To play");
    expect(rows[1].textContent).toContain("For Alya");
    expect(rows[1].textContent).toContain("Confirm or dispute the result by");
    expect(rows[1].textContent).toContain("Day and time to be arranged");
    expect(rows[1].querySelector("a")!.getAttribute("href")).toBe("/leagues/2#match-4");
    // Only the timed match has a calendar file.
    const buttons = screen.getAllByText("Add to calendar (.ics)");
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(blobs).toHaveLength(1);
    const text = await blobs[0].text();
    expect(text).toContain("UID:tournament-12@mysenam");
    expect(text).toContain("SUMMARY:Club Open: v Aina L.");
  });

  it("shows a match between two of the account's children once, naming both, with the venue settling it (B149)", async () => {
    answer = {
      matches: [
        match({ key: "ladder-9", kind: "ladder", forName: "Hana Omar", opponent: "Nadia Omar", alsoFor: { forName: "Nadia Omar", asPartner: false }, action: { kind: "venue" }, link: "/ladders/1#challenge-9" }),
      ],
    };
    render(<MyMatches />);
    await act(async () => {});
    const rows = screen.getAllByTestId("my-match");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("v Nadia Omar");
    expect(rows[0].textContent).toContain("For Hana Omar");
    expect(rows[0].textContent).toContain("Both sides yours");
    expect(rows[0].textContent).toContain("The venue settles the result");
  });

  it("shows nothing when there is nothing to play", async () => {
    answer = { matches: [] };
    const { container } = render(<MyMatches />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });
});

describe("a box league's result form", () => {
  const season = { id: 9, number: 1, startsOn: "2026-11-01", endsOn: "2026-11-29", status: "running" };
  const boxLeague = {
    league: {
      id: 2, venueId: 1, venueName: "Arena", area: "PJ", name: "Tennis Box", sport: "tennis", teamSize: 1, who: "anyone", level: null, boxSize: 4, moves: 1,
      seasonDays: 28, fee: 0, description: null, status: "running", players: 2, current: season, payOnline: false, rules: DEFAULT_RULES, template: "tennis_sets", rated: false,
      seasons: [season], viewing: season, boxes: [{ boxNo: 1, table: [] }], places: [],
      matches: [{ id: 40, boxNo: 1, a: 1, b: 2, score: null, winner: null, status: "unplayed", reportedBy: null, reportedAt: null, version: 0 }],
      people: [{ id: 1, name: "Me Player", status: "active" }, { id: 2, name: "Them Player", status: "active" }],
    },
    mine: { playerId: 1, name: "Me Player", place: { id: 1, playerId: 1, boxNo: 1, finish: null, move: null, paid: true, withdrawn: false }, contacts: [] },
    managed: [],
    people: [],
    signedIn: true,
  };
  it("hints the sport's own score and anchors each match for the emails' links", async () => {
    params.id = "2";
    answer = boxLeague;
    const { container } = render(<LeaguePage />);
    await act(async () => {});
    expect(container.querySelector("#match-40")).toBeTruthy();
    fireEvent.click(screen.getByText("Report the score"));
    expect(screen.getByLabelText("Score, your games first").getAttribute("placeholder")).toBe("6-4, 3-6, 7-5");
  });

  it("heads the season with its days in words, as the competition cards do, not as stored (B138)", async () => {
    params.id = "2";
    answer = boxLeague;
    const { container } = render(<LeaguePage />);
    await act(async () => {});
    const heading = screen.getByRole("heading", { name: /^Season 1/ });
    expect(heading.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(heading.textContent).toMatch(/1 Nov.* – .*29 Nov/);
    expect(container.textContent).not.toContain("2026-11-01");
  });
});

describe("a pair's entry and its partner", () => {
  const pairs = {
    id: 5, venueId: 1, venueName: "Arena", area: "PJ", name: "Doubles Open", sport: "badminton", format: "knockout", teamSize: 2, entryKind: "pair", roster: null,
    template: "racket_best_of_3", category: "open", level: null, entryFee: 0, maxEntries: 16, groupSize: 4, advance: 2, startsOn: "2026-12-05", endsOn: "2026-12-05",
    startMin: 540, endMin: 1080, startHour: 9, endHour: 18, matchMinutes: 30, description: null, status: "closed", courtIds: [7], entered: 2, waitlisted: 0,
    payOnline: false, rules: DEFAULT_RULES, competition: null, entriesCloseOn: null, ageRange: null, membersOnly: false, entries: [{ id: 70, name: "Hana / Kim", status: "entered" }],
    matches: [], groups: [], corrections: [], issues: [], performance: null,
  };
  const mine = { id: 70, name: "Hana / Kim", status: "entered", seed: null, paid: false, out: null };

  it("invites the partner by email from the holder's own entry", async () => {
    params.id = "5";
    answer = { tournament: pairs, mine, managed: [], people: [], signedIn: true, partner: { invited: null, accepted: null }, partnered: [] };
    render(<TournamentPage />);
    await act(async () => {});
    const box = screen.getByTestId("partner-invite");
    fireEvent.change(box.querySelector('input[type="email"]')!, { target: { value: "kim@example.my" } });
    await act(async () => {
      fireEvent.submit(box.querySelector("form")!);
    });
    expect(posts.map((p) => p.body)).toContainEqual({ action: "invite_partner", email: "kim@example.my" });
  });

  it("says when the partner accepted, without a name, and shows the partner which entry they are on", async () => {
    params.id = "5";
    answer = { tournament: pairs, mine, managed: [], people: [], signedIn: true, partner: { invited: null, accepted: { at: "2026-11-20 10:00:00" } }, partnered: [] };
    const first = render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByText("Your partner accepted with their own account: they see this entry and its matches.")).toBeTruthy();
    first.unmount();
    answer = { tournament: pairs, mine: null, managed: [], people: [], signedIn: true, partner: null, partnered: [{ entryId: 70, childName: null }] };
    render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByTestId("partnered-entry").textContent).toContain("You are the partner on the entry Hana / Kim, with your own account.");
  });
});
