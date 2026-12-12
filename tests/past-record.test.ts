import { describe, expect, it } from "vitest";

import type { PastCompetition } from "../src/lib/past-competitions";
import { isTitle, recordBySport } from "../src/lib/past-record";

/**
 * A player's own record (docs/features/tournaments.md#your-record): their past competitions added up sport by sport,
 * from the list the account page already has. Only the account's own places count, never one it entered for somebody it
 * acts for; an event called off counts for nothing; a title is winning the event outright, not a box or a group.
 */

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

describe("a player's own record", () => {
  it("adds up competitions, matches and titles sport by sport, most competitions first", () => {
    const record = recordBySport([
      past({ key: "t1", outcome: { kind: "place", place: 1, of: 8 }, record: { won: 3, drawn: 0, lost: 0 } }),
      past({ key: "l1", kind: "league", sport: "badminton", season: 2, outcome: { kind: "place", place: 1, of: 4, box: 3, move: "up" }, record: { won: 2, drawn: 1, lost: 0 } }),
      past({ key: "t2", sport: "tennis", outcome: { kind: "knocked_out", round: 2, rounds: 3 }, record: { won: 1, drawn: 0, lost: 1 } }),
      past({ key: "t3", outcome: { kind: "played" }, record: null }),
      past({ key: "p1", asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 2 } }),
    ]);
    expect(record).toEqual([
      { sport: "badminton", competitions: 4, won: 6, drawn: 1, lost: 2, titles: 1 },
      { sport: "tennis", competitions: 1, won: 1, drawn: 0, lost: 1, titles: 0 },
    ]);
  });

  it("leaves out what the account entered for somebody else, and events called off", () => {
    const record = recordBySport([
      past({ key: "child", forName: "Nur Iman", outcome: { kind: "place", place: 1, of: 8 }, record: { won: 4, drawn: 0, lost: 0 } }),
      past({ key: "off", outcome: { kind: "called_off" }, record: null }),
      past({ key: "mine", sport: "pickleball", outcome: { kind: "withdrew" }, record: { won: 0, drawn: 0, lost: 1 } }),
    ]);
    expect(record).toEqual([{ sport: "pickleball", competitions: 1, won: 0, drawn: 0, lost: 1, titles: 0 }]);
    expect(recordBySport([past({ forName: "Nur Iman" })])).toEqual([]);
    expect(recordBySport([])).toEqual([]);
  });

  it("counts a title only for winning the event outright", () => {
    expect(isTitle({ kind: "place", place: 1, of: 8 })).toBe(true);
    expect(isTitle({ kind: "place", place: 1, of: 4, box: 2 })).toBe(false);
    expect(isTitle({ kind: "place", place: 1, of: 4, group: 1 })).toBe(false);
    expect(isTitle({ kind: "place", place: 2, of: 8 })).toBe(false);
    expect(isTitle({ kind: "played" })).toBe(false);
  });

  it("is ordered by sport when the count is level, so the same list always reads the same", () => {
    const record = recordBySport([past({ key: "a", sport: "tennis" }), past({ key: "b", sport: "badminton" })]);
    expect(record.map((r) => r.sport)).toEqual(["badminton", "tennis"]);
  });
});
