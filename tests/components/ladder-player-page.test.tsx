// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";

const params = { id: "41" };
vi.mock("next/navigation", () => ({ useParams: () => params }));

import LadderPage from "../../src/app/ladders/[id]/page";
import { translator } from "../../src/lib/i18n";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * A ladder's page for a player (docs/features/tournaments.md#ladders): joining an adult ladder says, before joining,
 * that an accepted challenge shows each side the other's phone number; a result reported is folded to *Change your
 * report* rather than left looking unsent; days are words, never ISO dates.
 */

let answer: Record<string, unknown> = {};
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => answer }))
  );
});
afterEach(() => vi.unstubAllGlobals());

const t = translator("en");

function ladder(over: Record<string, unknown> = {}) {
  return {
    id: 41,
    venueId: 1,
    venueName: "Arena Damansara",
    name: "Club Ladder",
    sport: "badminton",
    teamSize: 1,
    who: "anyone",
    audience: "adults",
    level: null,
    description: null,
    status: "open",
    rules: DEFAULT_RULES,
    rated: false,
    settings: { reach: 3, respondDays: 3, playDays: 14 },
    kind: "players",
    courtTime: { on: false, courtIds: [], minutes: null, matchMinutes: 40, needsConfirmation: true },
    team: null,
    players: 2,
    season: { id: 1, number: 1, startedOn: "2026-11-01" },
    seasons: [{ id: 1, number: 1, startedOn: "2026-11-01", endedOn: null }],
    viewing: { id: 1, number: 1, startedOn: "2026-11-01", endedOn: null },
    rows: [
      { playerId: 20, rank: 1, name: "Top Player", frozenUntil: null },
      { playerId: 21, rank: 2, name: "Low Player", frozenUntil: null },
    ],
    results: [],
    ...over,
  };
}

function challenge(over: Record<string, unknown> = {}) {
  return {
    id: 90,
    challenger: 21,
    challenged: 20,
    challengerName: "Low Player",
    challengedName: "Top Player",
    status: "accepted",
    awaiting: null,
    respondBy: null,
    playBy: "2026-12-20",
    proposedOn: null,
    proposedMin: null,
    proposedBy: null,
    agreedOn: null,
    agreedMin: null,
    winner: null,
    score: null,
    forfeit: false,
    reportedBy: null,
    version: 1,
    rev: 1,
    hold: null,
    contact: null,
    booking: null,
    ...over,
  };
}

const place = (c: Record<string, unknown>) => ({
  playerId: 21,
  name: "Low Player",
  participantId: null,
  rank: 2,
  frozenUntil: null,
  targets: [],
  open: [c],
  history: [],
  bookingPage: "/venue/1",
  partner: null,
  asPartner: false,
});

describe("a ladder's page for a player", () => {
  it("says before joining an adult ladder that an accepted challenge shows the other side their phone number", async () => {
    answer = { ladder: ladder(), mine: [], partnered: [], people: [], managed: [], signedIn: true };
    render(<LadderPage />);
    await act(async () => {});
    expect(screen.getByTestId("ladder-share-note").textContent).toBe(t("ldp.shareNote"));
    expect(screen.getByText("2 players", { exact: false })).toBeTruthy();
  });

  it("says nothing of numbers on a junior ladder, where none are shown", async () => {
    answer = { ladder: ladder({ audience: "juniors" }), mine: [], partnered: [], people: [{ id: 5, name: "Nur Iman" }], signedIn: true };
    render(<LadderPage />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: t("ldp.joinBtn") })).toBeTruthy();
    expect(screen.queryByTestId("ladder-share-note")).toBeNull();
  });

  it("asks for the result while the match waits for one, and folds it to Change your report once sent", async () => {
    answer = { ladder: ladder(), mine: [place(challenge())], partnered: [], people: [], managed: [], signedIn: true };
    const { unmount } = render(<LadderPage />);
    await act(async () => {});
    const open = screen.getByTestId("ladder-report");
    expect(open.tagName).toBe("DIV");
    expect(within(open).getByText(t("ldp.report"))).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    unmount();

    answer = { ladder: ladder(), mine: [place(challenge({ status: "reported", reportedBy: 21, winner: 21, score: "21-10, 21-12", version: 2 }))], partnered: [], people: [], managed: [], signedIn: true };
    render(<LadderPage />);
    await act(async () => {});
    const sent = screen.getByTestId("ladder-report");
    expect(sent.tagName).toBe("DETAILS");
    expect(sent.hasAttribute("open")).toBe(false);
    expect(within(sent).getByText(t("ldp.changeReport"))).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
