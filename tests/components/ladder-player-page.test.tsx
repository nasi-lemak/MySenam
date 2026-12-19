// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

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

  it("chooses nobody to join for an account that manages people, until it is asked, as entering a tournament does (B136, FAM-13)", async () => {
    answer = { ladder: ladder({ audience: "juniors" }), mine: [], partnered: [], people: [{ id: 5, name: "Nur Iman" }, { id: 6, name: "Adam" }], signedIn: true };
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
        return { ok: true, json: async () => answer };
      })
    );
    render(<LadderPage />);
    await act(async () => {});
    const who = screen.getByRole("combobox", { name: t("ldp.joinWho") }) as HTMLSelectElement;
    expect(who.value).toBe("");
    expect(who.required).toBe(true);
    expect(within(who).getByRole("option", { name: t("lg5.choose") })).toBeTruthy();
    // Nobody chosen: nothing is sent.
    await act(async () => void fireEvent.submit(who.closest("form")!));
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.change(who, { target: { value: "6" } }));
    await act(async () => void fireEvent.submit(who.closest("form")!));
    expect(posts).toEqual([{ action: "join", participantId: 6 }]);
    // The account holder themself, chosen as such.
    await act(async () => void fireEvent.change(who, { target: { value: "me" } }));
    await act(async () => void fireEvent.submit(who.closest("form")!));
    expect(posts[1]).toEqual({ action: "join" });
  });

  it("with only the account holder to join, asks nothing and joins them", async () => {
    answer = { ladder: ladder({ audience: "juniors" }), mine: [], partnered: [], people: [], signedIn: true };
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
        return { ok: true, json: async () => answer };
      })
    );
    render(<LadderPage />);
    await act(async () => {});
    expect(screen.queryByRole("combobox")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t("ldp.joinBtn") })));
    expect(posts).toEqual([{ action: "join" }]);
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

  it("adds a booking made another way by its code, in a labelled field a phone does not correct, Enter included", async () => {
    answer = { ladder: ladder(), mine: [place(challenge())], partnered: [], people: [], managed: [], signedIn: true };
    render(<LadderPage />);
    await act(async () => {});
    const fetchMock = vi.mocked(fetch);
    const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([u, init]) => [u, JSON.parse(String((init as RequestInit).body))]);
    const field = screen.getByLabelText(t("ofc1.lb.code"));
    expect(field.getAttribute("placeholder")).toBeNull();
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(field.getAttribute("autocorrect")).toBe("off");
    expect(field.getAttribute("autocapitalize")).toBe("characters");
    expect(field.getAttribute("spellcheck")).toBe("false");
    // Too short to be a code: Enter sends nothing.
    fireEvent.change(field, { target: { value: "MS" } });
    await act(async () => void fireEvent.submit(field.closest("form")!));
    expect(posts()).toEqual([]);
    fireEvent.change(field, { target: { value: "MS-LAD001" } });
    await act(async () => void fireEvent.submit(field.closest("form")!));
    expect(posts()).toEqual([["/api/ladders/41/challenges/90", { action: "attach_booking", code: "MS-LAD001" }]]);
  });

  it("leaves the ladder only once confirmed in the page's own dialog, which says who moves up and what is cancelled", async () => {
    answer = { ladder: ladder(), mine: [place(challenge())], partnered: [], people: [], managed: [], signedIn: true };
    render(<LadderPage />);
    await act(async () => {});
    const fetchMock = vi.mocked(fetch);
    const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([u, init]) => [u, JSON.parse(String((init as RequestInit).body))]);
    fireEvent.click(screen.getByRole("button", { name: t("ldp.leave") }));
    await act(async () => {});
    let dialog = screen.getByRole("dialog", { name: t("ldp.leaveTitle") });
    expect(dialog.textContent).toContain("Those below you move up, and your open challenges are cancelled.");
    fireEvent.click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    await act(async () => {});
    expect(posts()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: t("ldp.leave") }));
    await act(async () => {});
    dialog = screen.getByRole("dialog", { name: t("ldp.leaveTitle") });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ldp.leave") }));
    await act(async () => {});
    expect(posts()).toEqual([["/api/ladders/41", { action: "leave", playerId: 21 }]]);
  });
});
