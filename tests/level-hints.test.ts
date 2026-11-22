import { describe, expect, it } from "vitest";

import { LEVELS } from "../src/lib/games";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";
import { levelFamily, levelHintPhrase } from "../src/lib/level-hints";

/**
 * What each level means, in one line, worded for the kind of sport (docs/features/matchmaking.md#what-each-level-means).
 * Only words: the four stored levels, and every rule comparing them, stay as they are.
 */

describe("what each level means", () => {
  it("is worded for racket sports, team sports, and everything else", () => {
    expect(levelFamily("badminton")).toBe("racket");
    expect(levelFamily("padel")).toBe("racket");
    expect(levelFamily("futsal")).toBe("team");
    expect(levelFamily("football")).toBe("team");
    expect(levelFamily("climbing")).toBe("general");
    expect(levelFamily("swimming")).toBe("general");
    expect(levelFamily(null)).toBe("general");
    expect(levelFamily("an_operators_own")).toBe("general");
    expect(levelHintPhrase("beginner", "badminton")).toBe("games.levelHint.racket.beginner");
    expect(levelHintPhrase("competitive", "futsal")).toBe("games.levelHint.team.competitive");
    expect(levelHintPhrase("advanced")).toBe("games.levelHint.general.advanced");
  });

  it("has a line for every level and family, in every language", () => {
    for (const family of ["racket", "team", "general"] as const)
      for (const level of LEVELS) {
        const key = `games.levelHint.${family}.${level}` as const;
        for (const locale of LOCALES) expect(DICTIONARIES[locale][key], `${locale} ${key}`).toBeTruthy();
        for (const locale of ["ms", "zh", "ta"] as const) expect(DICTIONARIES[locale][key], `${locale} ${key}`).not.toBe(DICTIONARIES.en[key]);
      }
  });

  it("counts first-timers as beginners: there is no separate level, so matching is unchanged", () => {
    expect(LEVELS).toEqual(["beginner", "intermediate", "advanced", "competitive"]);
    for (const family of ["racket", "team", "general"] as const) expect(DICTIONARIES.en[`games.levelHint.${family}.beginner`]).toMatch(/^First time/);
  });
});
