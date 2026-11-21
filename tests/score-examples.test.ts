import { describe, expect, it } from "vitest";
import { scoreRefusal } from "../src/lib/brackets";
import { TEMPLATES } from "../src/lib/competition-templates";
import { SCORE_EXAMPLES, scoreExample } from "../src/lib/result-text";
import { DEFAULT_RULES } from "../src/lib/tournament-rules";
import { challengeBookingHref } from "../src/lib/booking-address";
import { matchIcs } from "../src/lib/match-calendar";

/**
 * A result form's hint is the sport's own way of writing a score (lib/result-text.ts), for leagues, ladders and team
 * leagues as for tournaments; a ladder challenge's "Book a court" opens the venue's board on the time agreed
 * (lib/booking-address.ts); a match is a calendar file (lib/match-calendar.ts).
 */
describe("the score example for each sport", () => {
  const headToHead = TEMPLATES.filter((t) => !t.rules.performance && t.key !== "custom");

  it("has one for every head-to-head template, written the template's way", () => {
    expect(headToHead.filter((t) => !SCORE_EXAMPLES[t.key]).map((t) => t.key)).toEqual([]);
    for (const t of headToHead) expect(SCORE_EXAMPLES[t.key].kind).toBe(t.rules.scoring.kind);
  });

  it("is a score the template's own rules take, the first-named side winning", () => {
    const refused = headToHead.map((t) => [t.key, scoreRefusal(SCORE_EXAMPLES[t.key].example, true, t.rules.scoring)]).filter(([, r]) => r !== null);
    expect(refused).toEqual([]);
  });

  it("is the template's while its scoring is of that kind, else the general one for the kind", () => {
    const tennis = TEMPLATES.find((t) => t.key === "tennis_sets")!;
    expect(scoreExample({ rules: tennis.rules, template: "tennis_sets" })).toBe("6-4, 3-6, 7-5");
    expect(scoreExample({ rules: TEMPLATES.find((t) => t.key === "basketball_points")!.rules, template: "basketball_points" })).toBe("78-71");
    // Changed to a tally after being set up from a sets template: the tally's general example.
    const tallied = { ...DEFAULT_RULES, scoring: { ...DEFAULT_RULES.scoring, kind: "tally" as const } };
    expect(scoreExample({ rules: tallied, template: "tennis_sets" })).toBe("3-2");
    expect(scoreExample({ rules: DEFAULT_RULES, template: null })).toBe("21-15, 18-21, 21-10");
    expect(scoreExample({ rules: DEFAULT_RULES })).toBe("21-15, 18-21, 21-10");
  });
});

describe("booking a court for a ladder challenge", () => {
  const page = "/venue/7?sport=badminton";

  it("opens the board on the agreed day, start and length, any court", () => {
    const href = challengeBookingHref(page, { agreedOn: "2026-12-03", agreedMin: 19 * 60 + 30 }, 45);
    const url = new URL(href, "https://x.test");
    expect(url.pathname).toBe("/venue/7");
    expect(Object.fromEntries(url.searchParams)).toEqual({ sport: "badminton", date: "2026-12-03", court: "any", start: String(19 * 60 + 30), minutes: "45" });
  });

  it("opens on the day alone with no time agreed, and as it is with no day", () => {
    expect(Object.fromEntries(new URL(challengeBookingHref(page, { agreedOn: "2026-12-03", agreedMin: null }, 45), "https://x.test").searchParams)).toEqual({ sport: "badminton", date: "2026-12-03" });
    expect(challengeBookingHref(page, { agreedOn: null, agreedMin: null }, 45)).toBe(page);
  });
});

describe("a match as a calendar file", () => {
  it("is one event at the venue's time, with its own id, escaped, and a reminder", () => {
    const ics = matchIcs({ key: "tournament-12", date: "2026-12-03", startMin: 19 * 60, minutes: 45, timeZone: "Asia/Kuala_Lumpur", summary: "Open, Doubles: v Aina L.", location: "Court 2, Dewan; PJ", url: "https://x.test/tournaments/1#match-12" })!;
    expect(ics).toContain("UID:tournament-12@mysenam");
    // 19:00 in Kuala Lumpur (UTC+8) is 11:00 UTC; 45 minutes on.
    expect(ics).toContain("DTSTART:20261203T110000Z");
    expect(ics).toContain("DTEND:20261203T114500Z");
    expect(ics).toContain("SUMMARY:Open\\, Doubles: v Aina L.");
    expect(ics).toContain("LOCATION:Court 2\\, Dewan\\; PJ");
    expect(ics).toContain("TRIGGER:-PT1H");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l, "utf8") <= 75)).toBe(true);
  });

  it("is nothing without a day and time", () => {
    expect(matchIcs({ key: "league-1", date: "", startMin: 0, minutes: 0, summary: "x", location: "y" })).toBeNull();
  });
});
