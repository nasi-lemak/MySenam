// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import type { ReactElement } from "react";
import { TournamentsTab } from "../../src/components/admin/TournamentsTab";
import { goAhead, keepAsIs } from "./site-dialog";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import { staffMay, type StaffRole } from "../../src/lib/roles";
import { TEMPLATES } from "../../src/lib/competition-templates";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";
import { formatMinute } from "../../src/lib/interval";

/**
 * The organiser's screen for a tournament: a performance event's heats are
 * entered lane by lane, and progression a correction left wrong is resolved
 * — let stand or replayed — with a reason and the token of what was reviewed.
 */

const venue = {
  id: 1,
  name: "Sunway Aquatic",
  openMin: 6 * 60,
  closeMin: 22 * 60,
  courts: [{ id: 7, name: "Lap Pool", sport: "swimming", activities: [] }],
} as never;

const base = {
  id: 9,
  venueId: 1,
  venueName: "Sunway Aquatic",
  area: "Subang",
  name: "Club Gala",
  sport: "swimming",
  teamSize: 1,
  entryKind: "player",
  roster: null,
  category: "open",
  level: null,
  entryFee: 0,
  maxEntries: 16,
  groupSize: 4,
  advance: 2,
  startsOn: "2026-11-20",
  endsOn: "2026-11-20",
  startMin: 540,
  endMin: 1020,
  startHour: 9,
  endHour: 17,
  matchMinutes: 10,
  description: null,
  status: "drawn",
  courtIds: [7],
  entered: 2,
  waitlisted: 0,
  payOnline: false,
  groups: [],
  corrections: [],
};

const gala = {
  ...base,
  format: "performance",
  template: "swimming_heats",
  rules: { ...DEFAULT_RULES, performance: { measure: "time", better: "lower", attempts: 1, aggregate: "best", heatSize: 8, finalSize: 8 } },
  entries: [
    { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: 61 },
    { id: 2, name: "Bala", status: "entered", seed: null, paid: false, out: null, entryMark: 62 },
  ],
  matches: [{ id: 50, stage: "heat", groupNo: null, round: 1, position: 1, a: null, b: null, courtId: 7, courtName: "Lap Pool", date: "2026-11-20", minute: 540, hour: 9, score: null, winner: null, next: null, nextSlot: null, status: "scheduled" }],
  issues: [],
  performance: {
    lines: {
      50: [
        { entryId: 1, lane: 4, status: "pending", attempts: [], result: null, shown: null, rank: null },
        { entryId: 2, lane: 5, status: "pending", attempts: [], result: null, shown: null, rank: null },
      ],
    },
    ranking: [],
    tieForFinal: null,
  },
};

const cup = {
  ...base,
  name: "Open Cup",
  sport: "badminton",
  format: "knockout",
  template: "racket_best_of_3",
  rules: DEFAULT_RULES,
  entries: [
    { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: null },
    { id: 2, name: "Bala", status: "entered", seed: null, paid: false, out: null, entryMark: null },
    { id: 3, name: "Chong", status: "entered", seed: null, paid: false, out: null, entryMark: null },
  ],
  matches: [],
  performance: null,
  issues: [
    {
      id: 4,
      fromMatchId: 70,
      wrongEntry: 1,
      rightEntry: 2,
      affected: [{ matchId: 70, played: true, text: "Final: Aina played instead of Bala against Chong; Aina won 21-18, 21-19." }],
      status: "open",
      createdAt: "2026-11-20 10:00:00",
    },
  ],
};

const championship = {
  id: 3,
  venueId: 1,
  name: "Club Championships",
  sport: "badminton",
  startsOn: "2026-12-05",
  endsOn: "2026-12-06",
  startMin: 540,
  endMin: 1080,
  matchMinutes: 30,
  courtIds: [7],
  maxDivisionsPerPlayer: 2,
  description: null,
  status: "open",
};

let fetchMock: ReturnType<typeof vi.fn>;
let detail: unknown;
const posts: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  // The tournament opened is kept in the address (`&id=`); each test starts from the list.
  window.history.replaceState(null, "", "/admin");
  posts.length = 0;
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      posts.push({ url, body: JSON.parse(init.body ?? "{}") });
      return { ok: true, json: async () => ({ tournament: detail, changes: ["done"] }) };
    }
    if (url.startsWith("/api/admin/tournaments?"))
      return { ok: true, json: async () => ({ tournaments: [detail], competitions: [championship], templates: TEMPLATES, venueTemplates: [] }) };
    if (url.includes("/issues/"))
      return { ok: true, json: async () => ({ issue: cup.issues[0], replay: { possible: true, matches: [{ matchId: 70, name: "Final", needsSlot: true }] }, token: "tok-1" }) };
    return { ok: true, json: async () => ({ tournament: detail }) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function open() {
  render(<TournamentsTab venues={[venue]} />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await act(async () => {});
}

describe("a performance event's heats", () => {
  it("are entered lane by lane, a swimmer who did not start said so, and saved as performances", async () => {
    detail = gala;
    await open();
    fireEvent.change(screen.getByLabelText("Aina attempt 1"), { target: { value: "1:01.20" } });
    fireEvent.change(screen.getByLabelText("Bala status"), { target: { value: "dns" } });
    fireEvent.click(screen.getByRole("button", { name: "Save results" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({
      url: "/api/admin/tournaments/9/matches/50",
      body: { performances: [{ entryId: 1, status: "ok", attempts: ["1:01.20"] }, { entryId: 2, status: "dns" }] },
    });
  });
});

describe("progression a correction left wrong", () => {
  it("is shown with what it affects, and resolved only with a reason, against the token reviewed", async () => {
    detail = cup;
    await open();
    expect(screen.getByText(/Under review: Aina went on in place of Bala/)).toBeTruthy();
    expect(screen.getByText(/Final: Aina played instead of Bala/)).toBeTruthy();
    const stand = screen.getByRole("button", { name: "Let the results stand" }) as HTMLButtonElement;
    expect(stand.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/Both finalists agreed/), { target: { value: "Both finalists agreed it stands" } });
    expect(stand.disabled).toBe(false);
    await act(async () => void fireEvent.click(stand));
    expect(await goAhead()).toContain("It is recorded, with your reason.");
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ url: "/api/admin/tournaments/9/issues/4", body: { action: "stand", reason: "Both finalists agreed it stands", token: "tok-1" } });
  });
});

describe("calling a tournament off", () => {
  it("says first that fees paid online are owed back and entrants told; kept, nothing is sent; gone ahead, the same request as before", async () => {
    detail = { ...cup, issues: [] };
    await open();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Call it off" })));
    const said = await keepAsIs();
    expect(said).toContain("Call off Open Cup?");
    expect(said).toContain("fees paid online are owed back");
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Call it off" })));
    await goAhead();
    expect(posts).toEqual([{ url: "/api/admin/tournaments/9", body: { action: "cancel" } }]);
  });
});

describe("a competition's divisions", () => {
  it("are set up by choosing the competition: its days and courts are shown, not asked, and who may enter goes with the rest", async () => {
    detail = { ...cup, issues: [] };
    const badmintonVenue = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
    render(<TournamentsTab venues={[badmintonVenue]} />);
    await act(async () => {});
    expect(screen.getByText(/Club Championships/, { selector: "span" })).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue("On its own, holding its own courts"), { target: { value: "3" } });
    expect(screen.getByText(/Played in Club Championships's time/)).toBeTruthy();
    // Only the competition form below still asks for days.
    expect(screen.getAllByText("First day")).toHaveLength(1);
    fireEvent.change(screen.getByPlaceholderText("Open Singles, November"), { target: { value: "Girls Under 12" } });
    fireEvent.change(screen.getByLabelText("Oldest age"), { target: { value: "11" } });
    fireEvent.click(screen.getByLabelText("Members only"));
    fireEvent.click(screen.getAllByRole("button", { name: "Set it up and hold the courts" })[0]);
    await act(async () => {});
    expect(posts.at(-1)).toMatchObject({ url: "/api/admin/tournaments", body: { name: "Girls Under 12", competitionId: 3, ageMin: null, ageMax: 11, membersOnly: true, entriesCloseOn: null } });
  });

  it("start from a competition that holds the courts, with a cap on divisions per player", async () => {
    detail = { ...cup, issues: [] };
    const badmintonVenue = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
    render(<TournamentsTab venues={[badmintonVenue]} />);
    await act(async () => {});
    fireEvent.click(screen.getByText("Set up a competition with divisions"));
    fireEvent.change(screen.getByPlaceholderText("Club Championships 2026"), { target: { value: "Junior Open" } });
    fireEvent.change(screen.getByLabelText("Divisions per player (optional)"), { target: { value: "2" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Set it up and hold the courts" })[1]);
    await act(async () => {});
    expect(posts.at(-1)).toMatchObject({ url: "/api/admin/competitions", body: { name: "Junior Open", sport: "badminton", courtIds: [7], maxDivisionsPerPlayer: 2 } });
  });
});

describe("on the day", () => {
  const today = {
    ...cup,
    issues: [],
    ageRange: { min: 10, max: 15 },
    thirdPlace: true,
    stageMinutes: {},
    entries: [
      { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: null, checkedIn: false, guardian: { name: "Aunty Lim", consentAt: "2026-11-01 10:00:00" }, eligibilityChecked: null },
      { id: 2, name: "Bala", status: "entered", seed: null, paid: false, out: null, entryMark: null, checkedIn: true, guardian: null, eligibilityChecked: { at: "2026-11-20 08:00:00", by: "Desk" } },
    ],
    matches: [
      { id: 70, stage: "knockout", groupNo: null, round: 2, position: 2, placement: 3, a: 1, b: 2, courtId: 7, courtName: "Court 1", date: "2026-11-20", minute: 600, hour: 10, score: null, winner: null, next: null, nextSlot: null, loserNext: null, loserNextSlot: null, minutes: 45, status: "scheduled" },
    ],
  };

  it("checks entrants in, records an age check without the document, shows a declared minor's guardian as their word, and moves a fixture", async () => {
    detail = today;
    const badmintonVenue = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
    render(<TournamentsTab venues={[badmintonVenue]} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await act(async () => {});
    expect(screen.getByText(/guardian Aunty Lim agreed \(their word, not checked\)/)).toBeTruthy();
    expect(screen.getByText("✓ eligibility checked by Desk")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "check in" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ url: "/api/admin/tournaments/9/entries/1", body: { checkedIn: true } });
    fireEvent.click(screen.getAllByRole("button", { name: "age checked" })[0]);
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ url: "/api/admin/tournaments/9/entries/1", body: { eligibilityChecked: true } });
    // The third-place match, its length shown, moved and lengthened.
    expect(screen.getByText(/Third-place match/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`${formatMinute(600)}–${formatMinute(645)}`))).toBeTruthy();
    fireEvent.click(screen.getByText("Move…"));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-11-21" } });
    fireEvent.change(screen.getByDisplayValue("45"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Move it and tell the players" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ url: "/api/admin/tournaments/9/matches/70", body: { move: { date: "2026-11-21", startMin: 600, courtId: 7, minutes: 60 } } });
  });
});

/**
 * Setting up, the draw, rules, calling off, a correction's knock-on, moving a
 * fixture and disqualifying are a manager's (lib/roles.ts, and the matches and
 * entries routes by what is asked): front desk reads them and is not offered
 * them; it keeps entries, check-in, payments and results. A manager keeps all.
 */
describe("front desk and a manager", () => {
  const court = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
  const as = (role: StaffRole, ui: ReactElement) => render(<StaffMayProvider may={staffMay(role)}>{ui}</StaffMayProvider>);
  const openAs = async (role: StaffRole) => {
    as(role, <TournamentsTab venues={[court]} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await act(async () => {});
  };
  const readOnly = (el: HTMLElement) => el.closest("fieldset[disabled]") !== null;
  const underWay = {
    ...cup,
    issues: [],
    entries: [
      { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: null, checkedIn: false, guardian: null, eligibilityChecked: null },
      { id: 2, name: "Bala", status: "entered", seed: null, paid: false, out: null, entryMark: null, checkedIn: false, guardian: null, eligibilityChecked: null },
    ],
    matches: [
      { id: 70, stage: "knockout", groupNo: null, round: 1, position: 1, placement: null, a: 1, b: 2, courtId: 7, courtName: "Court 1", date: "2026-11-20", minute: 600, hour: 10, score: null, winner: null, next: null, nextSlot: null, loserNext: null, loserNextSlot: null, minutes: 45, status: "scheduled" },
    ],
  };
  const knockoutMovedOn = (preview: boolean) =>
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body ?? "{}");
        posts.push({ url, body });
        if (preview && body.preview)
          return { ok: true, json: async () => ({ preview: { token: "t", replace: { possible: true, changes: [], blockers: [] }, standingsOnly: { changes: [] } } }) };
        return { ok: false, status: 409, json: async () => ({ error: "The knockout has moved on from this match.", code: "KNOCKOUT_STARTED" }) };
      }
      return { ok: true, json: async () => ({ tournament: detail }) };
    });

  it("the list: the desk reads the competitions and set-up forms, with no call-off and nothing to submit", async () => {
    detail = { ...cup, issues: [] };
    as("desk", <TournamentsTab venues={[court]} />);
    await act(async () => {});
    expect(screen.getByText(/Club Championships/, { selector: "span" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Call off" })).toBeNull();
    const setUp = screen.getAllByRole("button", { name: "Set it up and hold the courts" });
    expect(setUp).toHaveLength(2);
    for (const b of setUp) expect(readOnly(b)).toBe(true);
    // Said once, above the first form.
    expect(screen.getAllByText("A manager changes this.")).toHaveLength(1);
  });

  it("the list: a manager calls off and sets up", async () => {
    detail = { ...cup, issues: [] };
    as("manager", <TournamentsTab venues={[court]} />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Call off" })).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Set it up and hold the courts" })) expect(readOnly(b)).toBe(false);
    expect(screen.queryByText("A manager changes this.")).toBeNull();
  });

  it("taking entries: the desk checks in and takes payment, and is given no draw, closing, details, template, rules or call-off", async () => {
    detail = { ...underWay, status: "open", matches: [] };
    await openAs("desk");
    expect(screen.getAllByRole("button", { name: "check in" })).toHaveLength(2);
    for (const name of ["Change details", "Close entries", "Make the draw", "Save as template", "Call it off"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
    // The rules are read, not changed.
    for (const rule of screen.getAllByDisplayValue("Stand as played")) expect(readOnly(rule)).toBe(true);
    // Taking somebody out stays; disqualifying is the organiser's.
    const out = screen.getByLabelText("Take Aina out") as HTMLSelectElement;
    expect(Array.from(out.options).map((o) => o.value)).toEqual(["", "withdrawn"]);
  });

  it("taking entries: a manager has every control", async () => {
    detail = { ...underWay, status: "open", matches: [] };
    await openAs("manager");
    for (const name of ["Change details", "Close entries", "Make the draw", "Save as template", "Call it off"]) expect(screen.getByRole("button", { name }), name).toBeTruthy();
    for (const rule of screen.getAllByDisplayValue("Stand as played")) expect(readOnly(rule)).toBe(false);
    expect(Array.from((screen.getByLabelText("Take Aina out") as HTMLSelectElement).options).map((o) => o.value)).toContain("disqualified");
  });

  it("under way: the desk enters a result but is not offered a fixture move, nor a correction once the knockout has moved on", async () => {
    detail = underWay;
    await openAs("desk");
    expect(screen.queryByText("Move…")).toBeNull();
    knockoutMovedOn(true);
    fireEvent.change(screen.getByLabelText("Score, Aina's points first"), { target: { value: "21-15, 21-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Aina won" }));
    await act(async () => {});
    // The result asked for, and no review of a correction after it: the refusal says why.
    expect(posts).toEqual([{ url: "/api/admin/tournaments/9/matches/70", body: { winner: 1, score: "21-15, 21-18" } }]);
    expect(screen.queryByRole("region", { name: "Correction" })).toBeNull();
    expect(screen.getByText("The knockout has moved on from this match.")).toBeTruthy();
  });

  it("under way: a manager moves a fixture and reviews a correction", async () => {
    detail = underWay;
    await openAs("manager");
    expect(screen.getByText("Move…")).toBeTruthy();
    knockoutMovedOn(true);
    fireEvent.click(screen.getByRole("button", { name: "Aina won" }));
    await act(async () => {});
    expect(posts.map((p) => p.body.preview === true)).toEqual([false, true]);
    expect(screen.getByRole("region", { name: "Correction" })).toBeTruthy();
  });

  it("a correction's knock-on: the desk reads what it affects, and letting it stand or replaying is not offered", async () => {
    detail = cup;
    await openAs("desk");
    expect(screen.getByText(/Final: Aina played instead of Bala/)).toBeTruthy();
    expect(readOnly(screen.getByRole("button", { name: "Let the results stand" }))).toBe(true);
  });

  it("a final's last places when level: the organiser's; each heat's marks stay the desk's", async () => {
    detail = { ...gala, performance: { ...gala.performance, tieForFinal: [1, 2] } };
    await openAs("desk");
    expect(readOnly(screen.getByRole("button", { name: "Put them in the final" }))).toBe(true);
    expect(readOnly(screen.getByRole("button", { name: "Save results" }))).toBe(false);
  });
});

/**
 * The tournament open is kept in the address as `&id=` (audit OPS-8): a link
 * or a reload opens it again, and going back to the list takes it out. The
 * desk's read-only settings read as text, not as white boxes (OPS-7).
 */
describe("the tournament open, in the address", () => {
  beforeEach(() => window.history.replaceState(null, "", "/admin?tab=tournaments"));

  it("opens the one the address names, writes the one opened and removes it on going back", async () => {
    detail = { ...cup, issues: [] };
    window.history.replaceState(null, "", "/admin?tab=tournaments&id=9");
    render(<TournamentsTab venues={[venue]} />);
    await act(async () => {});
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/admin/tournaments/9")).toBe(true);
    expect(screen.getByRole("heading", { name: /Open Cup/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "← All tournaments" }));
    await act(async () => {});
    expect(new URLSearchParams(window.location.search).get("id")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await act(async () => {});
    expect(new URLSearchParams(window.location.search).get("id")).toBe("9");
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("tournaments");
  });

  it("the desk's read-only rules are framed as text, still disabled", async () => {
    detail = { ...cup, issues: [], status: "open", matches: [] };
    render(
      <StaffMayProvider may={staffMay("desk")}>
        <TournamentsTab venues={[venue]} />
      </StaffMayProvider>
    );
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await act(async () => {});
    const rule = screen.getAllByDisplayValue("Stand as played")[0] as HTMLSelectElement;
    expect(rule.closest("fieldset[disabled]")).not.toBeNull();
    expect(rule.closest("fieldset")!.className).toContain("[&_select]:border-transparent");
  });
});

describe("an official's link", () => {
  it("is shown once with Copy beside it, which copies exactly that link and says Copied", async () => {
    detail = { ...cup, issues: [] };
    const official = "https://example.test/officials/tok-official";
    const listed = fetchMock.getMockImplementation() as (url: string, init?: { method?: string; body?: string }) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) =>
      init?.method === "POST" && url.endsWith("/officials") ? { ok: true, json: async () => ({ link: official }) } : listed(url, init)
    );
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      await open();
      fireEvent.change(screen.getByLabelText("Official's name"), { target: { value: "Encik Hakim" } });
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Give an official a link" })));
      expect(screen.getByTestId("official-link").textContent).toBe(official);
      await act(async () => void fireEvent.click(screen.getByTestId("official-link-copy")));
      expect(writeText).toHaveBeenCalledWith(official);
      expect(screen.getByTestId("official-link-copy").textContent).toContain("Copied");
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    }
  });
});

/** Found by the browser walk of tournaments on 19 December 2026 (B327–B336). */
describe("a match's row, as the walk found it", () => {
  const court = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
  const match = { id: 70, stage: "knockout", groupNo: null, round: 1, position: 1, placement: null, a: 1, b: 2, courtId: 7, courtName: "Court 1", date: "2027-02-20", minute: 540, hour: 9, score: null, winner: null, next: null, nextSlot: null, loserNext: null, loserNextSlot: null, minutes: 45, status: "scheduled", bracket: "main" };
  const twoWalkers = {
    ...cup,
    issues: [],
    entries: [
      { id: 1, name: "Amir Walker", status: "entered", seed: null, paid: false, out: null, entryMark: null },
      { id: 2, name: "Siti Walker", status: "entered", seed: null, paid: false, out: null, entryMark: null },
    ],
    matches: [match],
  };
  const openCourt = async () => {
    render(<TournamentsTab venues={[court]} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await act(async () => {});
  };

  it("names each side in full on its button, and the score field says whose points come first (B327, B329)", async () => {
    detail = twoWalkers;
    await openCourt();
    expect(screen.getByRole("button", { name: "Amir Walker won" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Siti Walker won" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Walker won" })).toBeNull();
    expect(screen.getByLabelText("Score, Amir Walker's points first")).toBeTruthy();
  });

  it("writes the match's day in words and names a one-match knockout its final (B335, B336)", async () => {
    detail = twoWalkers;
    await openCourt();
    const row = screen.getByTestId("match-row-70");
    expect(row.textContent).toContain("Sat, 20 Feb 2027");
    expect(row.textContent).not.toContain("2027-02-20");
    expect(row.textContent).toContain("Final");
    expect(row.textContent).not.toContain("Knockout round");
  });

  it("asks before a walkover or a retirement, and sends nothing when kept (B331)", async () => {
    detail = twoWalkers;
    await openCourt();
    fireEvent.change(screen.getByLabelText("Walkover to…"), { target: { value: "2" } });
    await act(async () => {});
    expect(await keepAsIs()).toContain("Give Siti Walker the match by walkover?");
    expect(posts).toEqual([]);
    fireEvent.change(screen.getByLabelText("Walkover to…"), { target: { value: "2" } });
    await act(async () => {});
    await goAhead();
    expect(posts).toEqual([{ url: "/api/admin/tournaments/9/matches/70", body: { winner: 2, walkover: true } }]);
    fireEvent.change(screen.getByLabelText("Retired"), { target: { value: "1:out" } });
    await act(async () => {});
    expect(await keepAsIs()).toContain("Siti Walker stopped, and is out of the event?");
    expect(posts).toHaveLength(1);
  });

  it("asks before overturning a recorded winner, saying what it was, and says so after (B331); says who entered it (B336)", async () => {
    detail = { ...twoWalkers, matches: [{ ...match, status: "done", winner: 2, score: "12-21, 16-21", resultBy: "official: Encik Hakim" }] };
    await openCourt();
    const row = screen.getByTestId("match-row-70");
    expect(row.textContent).toContain("entered by Encik Hakim, official");
    fireEvent.change(screen.getByLabelText("Score, Amir Walker's points first"), { target: { value: "21-19, 21-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Amir Walker won" }));
    await act(async () => {});
    // What it was, with the winner's points first.
    expect(await goAhead()).toContain("Was: Siti Walker won 21-12, 21-16.");
    expect(posts).toEqual([{ url: "/api/admin/tournaments/9/matches/70", body: { winner: 1, score: "21-19, 21-18" } }]);
    expect(screen.getByTestId("match-row-70").textContent).toContain("Was: Siti Walker won 21-12, 21-16.");
  });

  it("shows a refused result on its own row, not in the banner at the top (B328)", async () => {
    detail = twoWalkers;
    await openCourt();
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) =>
      init?.method === "POST" ? { ok: false, status: 409, json: async () => ({ error: "That score says the other side won." }) } : { ok: true, json: async () => ({ tournament: detail }) }
    );
    fireEvent.change(screen.getByLabelText("Score, Amir Walker's points first"), { target: { value: "10-21, 12-21" } });
    fireEvent.click(screen.getByRole("button", { name: "Amir Walker won" }));
    await act(async () => {});
    expect(screen.getByTestId("match-row-70").textContent).toContain("That score says the other side won.");
    expect(screen.queryByTestId("outcome-banner")?.textContent ?? "").toBe("");
  });
});

describe("entry fees not yet paid (B330)", () => {
  it("are counted beside the entries, said before the draw, and each is marked paid with 'Mark paid'", async () => {
    detail = {
      ...cup,
      issues: [],
      status: "open",
      entryFee: 30,
      entries: [
        { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: null },
        { id: 2, name: "Bala", status: "entered", seed: null, paid: true, out: null, entryMark: null },
        { id: 3, name: "Chong", status: "entered", seed: null, paid: false, out: null, entryMark: null },
        { id: 4, name: "Dina", status: "waitlisted", seed: null, paid: false, out: null, entryMark: null },
      ],
      matches: [],
    };
    await open();
    expect(screen.getByTestId("entries-unpaid").textContent).toBe("2 unpaid · RM60");
    expect(screen.getAllByRole("button", { name: "Mark paid" })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "unpaid" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make the draw" }));
    await act(async () => {});
    expect(await keepAsIs()).toContain("2 entries have not paid their fee yet (RM60 in all).");
  });
});

describe("setting a tournament up", () => {
  const court = { ...(venue as object), courts: [{ id: 7, name: "Court 1", sport: "badminton", activities: [] }] } as never;
  const listWith = (over: Record<string, unknown>, post: (body: Record<string, unknown>) => { ok: boolean; status?: number; json: () => Promise<unknown> }) =>
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body ?? "{}");
        posts.push({ url, body });
        return post(body);
      }
      if (url.startsWith("/api/admin/tournaments?")) return { ok: true, json: async () => ({ tournaments: [], competitions: [], templates: TEMPLATES, venueTemplates: [], ...over }) };
      return { ok: true, json: async () => ({ tournament: detail }) };
    });
  const setUp = async () => {
    render(<TournamentsTab venues={[court]} />);
    await act(async () => {});
    fireEvent.change(screen.getByPlaceholderText("Open Singles, November"), { target: { value: "Spring Open" } });
    // The tournament's form is the first; a competition's is below it.
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Set it up and hold the courts" })[0]));
  };

  it("says it is done and opens the new tournament (B332), with its link to copy and share", async () => {
    detail = { ...cup, issues: [], status: "open", name: "Spring Open", matches: [] };
    listWith({}, () => ({ ok: true, json: async () => ({ tournament: { ...(detail as object), entries: undefined } }) }));
    await setUp();
    expect(screen.getByRole("heading", { name: /Spring Open/ })).toBeTruthy();
    // In the banner (and floated at the foot of the screen while the banner is out of sight).
    expect(screen.getByTestId("outcome-banner").textContent).toBe("Spring Open is set up and its courts are held. Players can enter from its page.");
    expect(screen.getByTestId("tournament-share-copy")).toBeTruthy();
    const share = screen.getByTestId("tournament-share-whatsapp").getAttribute("href")!;
    expect(decodeURIComponent(share)).toContain("/tournaments/9");
    expect(decodeURIComponent(share)).not.toMatch(/token|officials/);
  });

  it("lists the day, time and court of each booking in the way, beside the button (B333)", async () => {
    listWith({}, () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "2 bookings are already in those hours. Move them, or choose other hours or courts.", clashes: 2, clashList: [{ date: "2027-01-09", startMin: 600, endMin: 660, court: "Court 1" }, { date: "2027-01-09", startMin: 720, endMin: 780, court: "Court 1" }] }),
    }));
    await setUp();
    const said = screen.getByTestId("hold-refusal");
    expect(said.textContent).toContain("2 bookings are already in those hours.");
    expect(within(said).getAllByRole("listitem").map((li) => li.textContent)).toEqual([`Sat, 9 Jan 2027, ${formatMinute(600)}–${formatMinute(660)}, Court 1`, `Sat, 9 Jan 2027, ${formatMinute(720)}–${formatMinute(780)}, Court 1`]);
    expect(screen.queryByTestId("outcome-banner")?.textContent ?? "").toBe("");
  });

  it("says that without online payment fees are paid at the counter (B330)", async () => {
    listWith({ paysOnline: false }, () => ({ ok: true, json: async () => ({}) }));
    render(<TournamentsTab venues={[court]} />);
    await act(async () => {});
    expect(screen.getByText(/No online payment is set up, so entry fees are paid at the venue's counter/)).toBeTruthy();
  });
});

describe("the scoring section", () => {
  it("names the template it came from as staff read it, not its key (B336)", async () => {
    detail = { ...cup, issues: [], status: "open", matches: [] };
    await open();
    expect(screen.getByText("Scoring and ranking (from the template Best of three games (badminton, pickleball))")).toBeTruthy();
    expect(screen.queryByText(/racket_best_of_3/)).toBeNull();
  });
});
