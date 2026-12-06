import { describe, expect, it } from "vitest";
import { CLOSING_SOON_DAYS, LIST_MAX, ladderStatus, leagueStatus, listLimit, teamLeagueStatus, tournamentStatus, type TournamentStatusInput } from "../src/lib/competition-status";

/**
 * One status per competition for its card (src/lib/competition-status.ts; docs/features/tournaments.md#finding-competitions):
 * worked out from stored fields only, display only. The edges: the last day for entries (and the first day standing in for
 * one), decision D1's three days, full with and without a waiting list, a draw made before and on the first day.
 */

const today = "2026-12-06";
const tour = (over: Partial<TournamentStatusInput> = {}): TournamentStatusInput => ({
  status: "open",
  startsOn: "2026-12-20",
  endsOn: "2026-12-21",
  entriesCloseOn: "2026-12-15",
  entered: 3,
  maxEntries: 16,
  ...over,
});

describe("a tournament's status", () => {
  it("is open until its last day for entries, with that day", () => {
    expect(tournamentStatus(tour(), today)).toEqual({ state: "open", date: "2026-12-15", dateIs: "closes" });
  });

  it("closes soon within three days of the last day for entries (D1), today counted as day 0", () => {
    expect(CLOSING_SOON_DAYS).toBe(3);
    expect(tournamentStatus(tour({ entriesCloseOn: "2026-12-10" }), today).state).toBe("open");
    expect(tournamentStatus(tour({ entriesCloseOn: "2026-12-09" }), today)).toEqual({ state: "closing_soon", date: "2026-12-09", dateIs: "closes" });
    expect(tournamentStatus(tour({ entriesCloseOn: today }), today).state).toBe("closing_soon");
  });

  it("is closed the day after its last day for entries, even before the scheduler has closed it", () => {
    expect(tournamentStatus(tour({ entriesCloseOn: "2026-12-05" }), today)).toEqual({ state: "closed", date: "2026-12-20", dateIs: "starts" });
  });

  it("with no last day for entries takes them to the end of its first day (ADR 0059)", () => {
    expect(tournamentStatus(tour({ entriesCloseOn: null, startsOn: "2026-12-30", endsOn: "2026-12-30" }), today)).toEqual({ state: "open", date: "2026-12-30", dateIs: "closes" });
    expect(tournamentStatus(tour({ entriesCloseOn: null, startsOn: "2026-12-08", endsOn: "2026-12-08" }), today).state).toBe("closing_soon");
    expect(tournamentStatus(tour({ entriesCloseOn: null, startsOn: today, endsOn: "2026-12-07" }), today).state).toBe("closing_soon");
    expect(tournamentStatus(tour({ entriesCloseOn: null, startsOn: "2026-12-05", endsOn: "2026-12-07" }), today)).toEqual({ state: "closed", date: "2026-12-07", dateIs: "ends" });
  });

  it("full, offers its waiting list (a tournament keeps one), ahead of closing soon", () => {
    expect(tournamentStatus(tour({ entered: 16 }), today)).toEqual({ state: "waitlist", date: "2026-12-15", dateIs: "closes" });
    expect(tournamentStatus(tour({ entered: 16, entriesCloseOn: "2026-12-07" }), today).state).toBe("waitlist");
    expect(tournamentStatus(tour({ entered: 15 }), today).state).toBe("open");
  });

  it("drawn, is closed before its first day and in progress from it until it is finished", () => {
    expect(tournamentStatus(tour({ status: "drawn" }), today)).toEqual({ state: "closed", date: "2026-12-20", dateIs: "starts" });
    expect(tournamentStatus(tour({ status: "drawn" }), "2026-12-20")).toEqual({ state: "in_progress", date: "2026-12-21", dateIs: "ends" });
    expect(tournamentStatus(tour({ status: "drawn" }), "2026-12-23").state).toBe("in_progress");
  });

  it("says closed, finished and called off as stored", () => {
    expect(tournamentStatus(tour({ status: "closed" }), today).state).toBe("closed");
    expect(tournamentStatus(tour({ status: "finished" }), today)).toEqual({ state: "finished", date: "2026-12-21", dateIs: "ended" });
    expect(tournamentStatus(tour({ status: "cancelled" }), today)).toEqual({ state: "cancelled", date: null, dateIs: null });
  });
});

describe("a team league's status", () => {
  const league = (over: Partial<Parameters<typeof teamLeagueStatus>[0]> = {}) => ({
    status: "forming" as const,
    startsOn: "2027-01-10",
    endsOn: "2027-04-10",
    entriesCloseOn: "2026-12-31" as string | null,
    teams: 2,
    maxTeams: 8,
    ...over,
  });

  it("takes teams until its last day for entries, closing soon within three days", () => {
    expect(teamLeagueStatus(league(), today)).toEqual({ state: "open", date: "2026-12-31", dateIs: "closes" });
    expect(teamLeagueStatus(league({ entriesCloseOn: "2026-12-09" }), today).state).toBe("closing_soon");
    expect(teamLeagueStatus(league({ entriesCloseOn: "2026-12-05" }), today)).toEqual({ state: "closed", date: "2027-01-10", dateIs: "starts" });
  });

  it("with no last day for entries, takes teams while it forms, the first day the date that matters", () => {
    expect(teamLeagueStatus(league({ entriesCloseOn: null }), today)).toEqual({ state: "open", date: "2027-01-10", dateIs: "starts" });
  });

  it("full, is full: a league of teams keeps no waiting list", () => {
    expect(teamLeagueStatus(league({ teams: 8 }), today)).toEqual({ state: "full", date: "2027-01-10", dateIs: "starts" });
  });

  it("scheduled, is closed before its first day and in progress from it; finished; stopped when closed early", () => {
    expect(teamLeagueStatus(league({ status: "scheduled" }), today).state).toBe("closed");
    expect(teamLeagueStatus(league({ status: "scheduled" }), "2027-01-10")).toEqual({ state: "in_progress", date: "2027-04-10", dateIs: "ends" });
    expect(teamLeagueStatus(league({ status: "finished" }), today)).toEqual({ state: "finished", date: "2027-04-10", dateIs: "ended" });
    expect(teamLeagueStatus(league({ status: "closed" }), today).state).toBe("stopped");
  });
});

describe("a box league's and a ladder's status", () => {
  it("a box league takes players while it runs: open while a season forms, in progress (still taking players for the next) while one is played", () => {
    expect(leagueStatus({ status: "running", current: { startsOn: "2026-12-10", endsOn: "2027-01-06", status: "forming" } })).toEqual({ state: "open", date: "2026-12-10", dateIs: "starts" });
    expect(leagueStatus({ status: "running", current: { startsOn: "2026-12-01", endsOn: "2026-12-28", status: "running" } })).toEqual({ state: "in_progress", date: "2026-12-28", dateIs: "ends" });
    expect(leagueStatus({ status: "running", current: null })).toEqual({ state: "open", date: null, dateIs: null });
    expect(leagueStatus({ status: "closed", current: null }).state).toBe("finished");
  });

  it("a ladder is open while it is, its season's first day the date", () => {
    expect(ladderStatus({ status: "open", season: { startedOn: "2026-11-01" } })).toEqual({ state: "open", date: "2026-11-01", dateIs: "started" });
    expect(ladderStatus({ status: "open", season: null })).toEqual({ state: "open", date: null, dateIs: null });
    expect(ladderStatus({ status: "closed", season: null }).state).toBe("finished");
  });
});

describe("a public list's limit", () => {
  it("is a whole number from 1 to 100, 100 when not given", () => {
    expect(LIST_MAX).toBe(100);
    expect(listLimit()).toBe(100);
    expect(listLimit(4)).toBe(4);
    expect(listLimit(3.7)).toBe(3);
    expect(listLimit(0)).toBe(1);
    expect(listLimit(-5)).toBe(1);
    expect(listLimit(1000)).toBe(100);
    expect(listLimit(Number.NaN)).toBe(100);
  });
});
