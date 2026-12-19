// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "21" }) }));

import TournamentPage from "../../src/app/tournaments/[id]/page";
import { TournamentCard } from "../../src/components/competitions/TournamentCard";
import { translator } from "../../src/lib/i18n";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * The public page of a division: it says which competition it is part of
 * and who may enter, and an age range asks the entrant (and a partner) for
 * a date of birth, sent with the entry.
 */

const division = {
  id: 21,
  venueId: 1,
  venueName: "Arena Damansara",
  area: "Damansara",
  timeZone: "Asia/Kuala_Lumpur",
  name: "Under 16 Doubles",
  sport: "badminton",
  format: "round_robin",
  teamSize: 2,
  entryKind: "pair",
  roster: null,
  template: "racket_best_of_3",
  category: "open",
  level: null,
  entryFee: 0,
  maxEntries: 16,
  groupSize: 4,
  advance: 2,
  startsOn: "2026-12-05",
  endsOn: "2026-12-05",
  startMin: 540,
  endMin: 1080,
  startHour: 9,
  endHour: 18,
  matchMinutes: 30,
  description: null,
  status: "open",
  courtIds: [7],
  entered: 3,
  waitlisted: 0,
  payOnline: false,
  rules: DEFAULT_RULES,
  competition: { id: 3, name: "Junior Open" },
  entriesCloseOn: "2026-11-28",
  ageRange: { min: 10, max: 15 },
  membersOnly: true,
  entries: [],
  matches: [],
  groups: [],
  corrections: [],
  issues: [],
  performance: null,
};

const posts: Record<string, unknown>[] = [];
// The page counts its status from the day at the venue (B116, B117): a week before entries close there.
const BEFORE_ENTRIES_CLOSE = new Date("2026-11-20T04:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(BEFORE_ENTRIES_CLOSE);
  posts.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") posts.push(JSON.parse(init.body ?? "{}"));
      return { ok: true, json: async () => ({ tournament: division, mine: null, signedIn: true }) };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a division's public page", () => {
  it("names its competition and who may enter, and sends the dates of birth an age range asks for", async () => {
    const { container } = render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByText("A division of Junior Open")).toBeTruthy();
    // Dates in the visitor's language, never as stored (B115).
    expect(screen.getByText("Ages 10 to 15 on 5 Dec · Members only · Entries close Sat, 28 Nov")).toBeTruthy();
    fireEvent.change(container.querySelector("input:not([type])")!, { target: { value: "Mei Ling" } });
    const dates = container.querySelectorAll('input[type="date"]');
    expect(dates).toHaveLength(2);
    fireEvent.change(dates[0], { target: { value: "2012-03-14" } });
    fireEvent.change(dates[1], { target: { value: "2013-07-01" } });
    // Both under 18 on the first day: a parent or guardian's name and agreement are asked for.
    fireEvent.change(screen.getByLabelText("Parent or guardian's name"), { target: { value: "Aunty Lim" } });
    fireEvent.click(screen.getByLabelText(/A parent or guardian of each entrant under 18 agrees/));
    fireEvent.click(screen.getByRole("button", { name: /Enter/ }));
    await act(async () => {});
    expect(posts.at(-1)).toMatchObject({ action: "enter", partnerName: "Mei Ling", birthDate: "2012-03-14", partnerBirthDate: "2013-07-01", guardianName: "Aunty Lim", guardianConsent: true });
  });
});

describe("entering a second child", () => {
  it("starts from an empty form, so nothing from the first entry, the guardian's agreement least of all, carries over", async () => {
    const { container } = render(<TournamentPage />);
    await act(async () => {});
    fireEvent.change(container.querySelector("input:not([type])")!, { target: { value: "Mei Ling" } });
    const dates = container.querySelectorAll('input[type="date"]');
    fireEvent.change(dates[0], { target: { value: "2012-03-14" } });
    fireEvent.change(dates[1], { target: { value: "2013-07-01" } });
    fireEvent.change(screen.getByLabelText("Parent or guardian's name"), { target: { value: "Aunty Lim" } });
    fireEvent.click(screen.getByLabelText(/A parent or guardian of each entrant under 18 agrees/));
    fireEvent.click(screen.getByRole("button", { name: /Enter/ }));
    await act(async () => {});
    expect(posts.at(-1)).toMatchObject({ action: "enter", birthDate: "2012-03-14" });
    expect((container.querySelector("input:not([type])") as HTMLInputElement).value).toBe("");
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="date"]')].map((d) => d.value)).toEqual(["", ""]);
    expect(screen.queryByLabelText(/A parent or guardian of each entrant under 18 agrees/)).toBeNull();
  });
});

describe("sharing a tournament on WhatsApp", () => {
  const shown = async (over: Record<string, unknown>) => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ tournament: { ...division, ...over }, mine: null, signedIn: false }) })));
    const view = render(<TournamentPage />);
    await act(async () => {});
    const a = screen.queryByTestId("tournament-share");
    const text = a ? new URL(a.getAttribute("href")!).searchParams.get("text") : null;
    view.unmount();
    return text;
  };

  it("offers the page to enter at while entries are open, the live board once drawn, and nothing once over", async () => {
    const open = (await shown({}))!;
    expect(open).toContain(`${division.name} at ${division.venueName}, `);
    expect(open).toContain(`Entries are open: ${window.location.origin}/tournaments/${division.id}`);
    expect(await shown({ status: "drawn", format: "knockout" })).toBe(
      `${division.name} at ${division.venueName} is on. Follow it live: ${window.location.origin}/tournaments/${division.id}/live`
    );
    expect(await shown({ status: "cancelled" })).toBeNull();
    expect(await shown({ status: "finished" })).toBeNull();
  });
});

describe("players entering their own results", () => {
  const drawn = {
    ...division,
    competition: null,
    ageRange: null,
    membersOnly: false,
    entriesCloseOn: null,
    teamSize: 1,
    entryKind: "player",
    status: "drawn",
    resultsBy: "players",
    entries: [
      { id: 1, name: "Aina", status: "entered", seed: null, paid: false, out: null, entryMark: null },
      { id: 2, name: "Bala", status: "entered", seed: null, paid: false, out: null, entryMark: null },
    ],
    matches: [{ id: 40, stage: "group", groupNo: 1, round: 1, position: 1, a: 1, b: 2, courtId: 7, courtName: "Court 1", date: "2026-12-05", minute: 540, hour: 9, score: null, winner: null, next: null, nextSlot: null, status: "scheduled" }],
  };
  const answer = (reports: unknown[], mine = { id: 1, name: "Aina", status: "entered" }) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "POST") posts.push(JSON.parse(init.body ?? "{}"));
        return { ok: true, json: async () => ({ tournament: drawn, mine, signedIn: true, reports }) };
      })
    );
  // The match's own day at the venue: a result is reported on or after it (B326).
  beforeEach(() => vi.setSystemTime(new Date("2026-12-05T04:00:00Z")));

  it("report their match: who won and the score", async () => {
    answer([]);
    render(<TournamentPage />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Who won"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Score"), { target: { value: "21-15, 21-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the result" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ action: "report", matchId: 40, winner: 1, score: "21-15, 21-18", walkover: false });
  });

  it("confirm what the other side reported, or say it is wrong", async () => {
    answer([{ id: 7, matchId: 40, entryId: 2, winner: 2, score: "15-21, 18-21", walkover: false, status: "pending", createdAt: "2026-12-05 10:00:00" }]);
    render(<TournamentPage />);
    await act(async () => {});
    // Kept with the first-named side's points first (15-21), said with the winner's first (B329).
    expect(screen.getByText(/The other side reported Bala won 21-15, 21-18/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "That's right" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ action: "confirm", matchId: 40 });
    fireEvent.click(screen.getByRole("button", { name: "That's wrong" }));
    fireEvent.change(screen.getByLabelText("What is wrong with it?"), { target: { value: "I won the first game" } });
    fireEvent.click(screen.getByRole("button", { name: "That's wrong" }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ action: "dispute", matchId: 40, note: "I won the first game" });
  });

  it("says a result with the winner's points first, as the player typed it (B329)", async () => {
    // Bala, the second-named side, typed their own points first and won; the score is kept with Aina's first.
    answer([{ id: 8, matchId: 40, entryId: 2, winner: 2, score: "12-21, 16-21", walkover: false, status: "pending", createdAt: "2026-12-05 10:00:00" }], { id: 2, name: "Bala", status: "entered" });
    render(<TournamentPage />);
    await act(async () => {});
    expect(screen.getByText("You reported Bala won 21-12, 21-16: waiting for the other side to confirm.")).toBeTruthy();
  });

  it("offers no report before the match's day, and says from when (B326)", async () => {
    vi.setSystemTime(new Date("2026-12-02T04:00:00Z"));
    answer([]);
    render(<TournamentPage />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Send the result" })).toBeNull();
    expect(screen.getByText("You can report the result from Sat, 5 Dec, the day it is played.")).toBeTruthy();
  });

  it("shows a refusal on the match's own row, its day in words (B328)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === "POST"
          ? { ok: false, status: 409, json: async () => ({ error: "This match is played on 2026-12-05: report its result on or after that day.", code: "TN_REPORT_NOT_YET", vars: { date: "2026-12-05" } }) }
          : { ok: true, json: async () => ({ tournament: drawn, mine: { id: 1, name: "Aina", status: "entered" }, signedIn: true, reports: [] }) }
      )
    );
    render(<TournamentPage />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Who won"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Score"), { target: { value: "21-15, 21-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the result" }));
    await act(async () => {});
    const row = document.getElementById("match-40")!;
    expect(row.querySelector('[role="alert"]')?.textContent).toBe("This match is played on Sat, 5 Dec 2026: report its result on or after that day.");
    // Not in the banner above the page.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});

describe("an entry the server refuses", () => {
  it("says why in an alert, so a screen reader announces it (found by the Teams 3 acceptance scenario)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === "POST"
          ? { ok: false, status: 409, json: async () => ({ error: "Dara Tester is 76 on 2026-12-05: this is for ages 18 to 40." }) }
          : { ok: true, json: async () => ({ tournament: { ...division, competition: null, ageRange: null, membersOnly: false, entriesCloseOn: null, teamSize: 1, entryKind: "player" }, mine: null, signedIn: true }) }
      )
    );
    render(<TournamentPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /Enter/ }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe("Dara Tester is 76 on 2026-12-05: this is for ages 18 to 40.");
  });
});

describe("the page, its share message and its card say the same status, counted on the venue's day (B116, B117)", () => {
  const t = translator("en");
  // 17:00 UTC on 28 November, the last day for entries: already 01:00 on the 29th in Kuala Lumpur, still the 28th in UTC.
  const AT_THE_DEADLINE = new Date("2026-11-28T17:00:00Z");
  const view = async (over: Record<string, unknown>) => {
    const tournament = { ...division, competition: null, ageRange: null, membersOnly: false, ...over };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ tournament, mine: null, signedIn: true }) })));
    const page = render(<TournamentPage />);
    await act(async () => {});
    const share = new URL(screen.getByTestId("tournament-share").getAttribute("href")!).searchParams.get("text")!;
    const result = {
      status: screen.getByTestId("tournament-status").getAttribute("data-state"),
      words: screen.getByTestId("tournament-status").textContent,
      header: screen.getByRole("heading", { level: 1 }).parentElement!.textContent!,
      share,
      enter: screen.queryByRole("button", { name: /Enter/ }) !== null,
    };
    page.unmount();
    render(<TournamentCard t={t} tournament={tournament as never} />);
    const card = screen.getByTestId("competition-status");
    const fromCard = { status: card.getAttribute("data-state"), words: card.textContent };
    cleanup();
    return { ...result, card: fromCard };
  };

  it("at a venue in Kuala Lumpur, entries have closed: no entering, no 'entries are open', on the page and the card alike", async () => {
    vi.setSystemTime(AT_THE_DEADLINE);
    const v = await view({ timeZone: "Asia/Kuala_Lumpur" });
    expect(v.status).toBe("closed");
    expect(v.words).toBe("Entries closed");
    expect(v.card).toEqual({ status: "closed", words: "Entries closed" });
    expect(v.enter).toBe(false);
    expect(v.share).not.toContain("Entries are open");
    expect(v.share).toBe(`Under 16 Doubles at Arena Damansara, Sat, 5 Dec, 9:00 AM–6:00 PM: ${window.location.origin}/tournaments/21`);
  });

  it("at a venue on UTC, the same instant is still the last day: entries close today, on the page, the card and the message", async () => {
    vi.setSystemTime(AT_THE_DEADLINE);
    const v = await view({ timeZone: "UTC" });
    expect(v.status).toBe("closing_soon");
    expect(v.card).toEqual({ status: "closing_soon", words: "Entries close soon" });
    expect(v.enter).toBe(true);
    expect(v.share).toContain(`Entries are open: ${window.location.origin}/tournaments/21`);
  });

  it("full, it takes entries onto the waiting list without saying entries are open", async () => {
    const v = await view({ entered: 16 });
    expect(v.status).toBe("waitlist");
    expect(v.card.status).toBe("waitlist");
    expect(v.enter).toBe(true);
    expect(v.share).not.toContain("Entries are open");
  });

  it("writes every date on the page in the visitor's language, never as stored (B115)", async () => {
    const v = await view({ ageRange: { min: 10, max: 15 }, startsOn: "2026-12-05", endsOn: "2026-12-06" });
    expect(v.header).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(v.header).toContain("5 Dec to 6 Dec, 9:00 AM–6:00 PM each day");
    expect(v.share).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
