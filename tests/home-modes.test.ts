import { describe, expect, it } from "vitest";
import { HOME_MODE_SPECS, homeQuery, homeScope, homeSearchHref, panelParams, readHomeChoice, sportForMode, type HomeChoice } from "../src/lib/home-modes";
import { readListStart } from "../src/lib/list-start";
import { addDays, todayISO } from "../src/lib/time";

/**
 * The front page's ways in (ADR 0096, src/lib/home-modes.ts): each hands its choices to a page that already searches
 * them, with the names that page reads, and the front page's own address keeps them for Back, a refresh or a link.
 */

const TODAY = "2026-12-04";
const base: HomeChoice = { mode: "venue", sport: "badminton", date: "", time: "any", minutes: null, level: "", near: null };
const bangsar = { lat: 3.13, lng: 101.67, km: 10, where: "Bangsar" };

describe("where each way in searches", () => {
  it("books a venue through court search, on one day, with a time of day and a length when chosen", () => {
    expect(homeSearchHref(base, TODAY)).toBe("/search?sport=badminton&date=2026-12-04");
    expect(homeSearchHref({ ...base, date: "2026-12-06", time: "evening", minutes: 90, near: bangsar }, TODAY)).toBe(
      "/search?sport=badminton&date=2026-12-06&from=17&to=23&minutes=90&near=3.13000%2C101.67000&km=10&where=Bangsar"
    );
  });

  it("finds classes and games on their own pages, any day and any activity allowed, with a level", () => {
    expect(homeSearchHref({ ...base, mode: "class", sport: "" }, TODAY)).toBe("/classes");
    expect(homeSearchHref({ ...base, mode: "class", sport: "yoga", level: "beginner", time: "evening" }, TODAY)).toBe("/classes?sport=yoga&level=beginner");
    expect(homeSearchHref({ ...base, mode: "game", date: "2026-12-05", level: "advanced", near: bangsar }, TODAY)).toBe(
      "/games?sport=badminton&date=2026-12-05&level=advanced&near=3.13000%2C101.67000&km=10&where=Bangsar"
    );
  });

  it("drops in through court search's walk-in way, for one day, never with a time", () => {
    expect(homeSearchHref({ ...base, mode: "dropin", sport: "gym", time: "evening", level: "beginner" }, TODAY)).toBe("/search?sport=gym&date=2026-12-04&way=walkIn");
  });

  it("asks each mode only what its search understands", () => {
    expect(HOME_MODE_SPECS.venue.fields).toContain("time");
    expect(HOME_MODE_SPECS.class.fields).not.toContain("time");
    expect(HOME_MODE_SPECS.game.fields).toContain("level");
    expect(HOME_MODE_SPECS.dropin.fields).toEqual(["activity", "where", "date"]);
  });
});

describe("switching ways in", () => {
  it("keeps the activity where the new way offers it, else any, else its first", () => {
    expect(sportForMode("badminton", ["yoga", "badminton"], true)).toBe("badminton");
    expect(sportForMode("badminton", ["yoga"], true)).toBe("");
    expect(sportForMode("badminton", ["gym", "swimming"], false)).toBe("gym");
    expect(sportForMode("", [], false)).toBe("");
  });

  it("starts on a signed-in customer's usual activity where it is offered, never over a choice, all activities included", () => {
    // Nothing chosen yet (undefined): the usual one, in any way in that offers it.
    expect(sportForMode(undefined, ["gym", "badminton"], true, "badminton")).toBe("badminton");
    expect(sportForMode(undefined, ["gym", "futsal"], true, "badminton")).toBe("");
    // A choice stands: an activity, or all of them ("").
    expect(sportForMode("futsal", ["gym", "futsal", "badminton"], true, "badminton")).toBe("futsal");
    expect(sportForMode("", ["gym", "badminton"], true, "badminton")).toBe("");
  });

  it("starts a guest on all activities, never the most popular (decision D-2)", () => {
    for (const mode of ["venue", "class", "game", "dropin"] as const) expect(HOME_MODE_SPECS[mode].anyActivity).toBe(true);
    expect(sportForMode(undefined, ["badminton", "futsal"], HOME_MODE_SPECS.venue.anyActivity)).toBe("");
  });
});

describe("the front page's address", () => {
  it("reads back what it wrote, keeping the venue list's own choices beside it", () => {
    const keep = new URLSearchParams({ area: "Bangsar", near: "3.13,101.67", km: "10" });
    const qs = homeQuery({ ...base, mode: "game", sport: "tennis", date: "2026-12-05", level: "beginner", time: "evening" }, keep);
    const q = new URLSearchParams(qs);
    expect(q.get("area")).toBe("Bangsar");
    expect(q.get("time")).toBeNull(); // a game has no time of day
    expect(readHomeChoice(q, ["venue", "game"])).toMatchObject({ mode: "game", sport: "tennis", date: "2026-12-05", level: "beginner", near: { lat: 3.13, lng: 101.67, km: 10 } });
    // The court search is the default, so it is not written.
    expect(new URLSearchParams(homeQuery(base, new URLSearchParams())).get("for")).toBeNull();
  });

  it("writes the activity only where it differs from the page's default, all activities as sport=all", () => {
    const empty = new URLSearchParams();
    expect(new URLSearchParams(homeQuery({ ...base, sport: "" }, empty)).get("sport")).toBeNull();
    expect(new URLSearchParams(homeQuery(base, empty, "badminton")).get("sport")).toBeNull();
    expect(new URLSearchParams(homeQuery({ ...base, sport: "" }, empty, "badminton")).get("sport")).toBe("all");
    expect(readHomeChoice(new URLSearchParams("sport=all"), ["venue"]).sport).toBe("");
  });

  it("keeps a court search's length, so More options opens on it again", () => {
    const q = new URLSearchParams(homeQuery({ ...base, minutes: 90 }, new URLSearchParams()));
    expect(q.get("minutes")).toBe("90");
    expect(readHomeChoice(q, ["venue"]).minutes).toBe(90);
    // Not for a game, which has no length here.
    expect(new URLSearchParams(homeQuery({ ...base, mode: "game", minutes: 90 }, new URLSearchParams())).get("minutes")).toBeNull();
  });

  it("gives the venue list's links the panel's choices alone, so an area or a page keeps them", () => {
    const q = new URLSearchParams("for=game&sport=all&date=2026-12-05&level=beginner&area=Bangsar&page=2");
    expect(panelParams(q, ["venue", "game"]).toString()).toBe("for=game&sport=all&date=2026-12-05&level=beginner");
    expect(panelParams(new URLSearchParams("sport=futsal&time=evening&minutes=120"), ["venue"]).toString()).toBe("sport=futsal&time=evening&minutes=120");
  });

  it("scopes the whole page by the address, else the usual activity, else all (decision D-2, option B)", () => {
    expect(homeScope(undefined, ["badminton", "futsal"])).toBe("");
    expect(homeScope(undefined, ["badminton", "futsal"], "futsal")).toBe("futsal");
    expect(homeScope("all", ["badminton", "futsal"], "futsal")).toBe("");
    expect(homeScope("badminton", ["badminton", "futsal"], "futsal")).toBe("badminton");
    expect(homeScope("squash", ["badminton"], "futsal")).toBe("");
  });

  it("leaves out what it does not understand, and a way in not offered here", () => {
    expect(readHomeChoice(new URLSearchParams("for=dropin&sport=<x>&date=soon&time=noon&level=pro&near=north"), ["venue", "class"])).toEqual({});
  });
});

describe("a list page started from an address", () => {
  it("takes the activity, a day within its window, a level and a place", () => {
    const today = todayISO();
    const q = new URLSearchParams({ sport: "yoga", date: addDays(today, 3), level: "beginner", near: "3.13,101.67", km: "25", where: "Bangsar" });
    expect(readListStart(q, 14)).toEqual({ sport: "yoga", date: addDays(today, 3), level: "beginner", near: { lat: 3.13, lng: 101.67, km: 25, where: "Bangsar" } });
    expect(readListStart(new URLSearchParams({ date: addDays(today, 20), level: "x", near: "999,1", km: "7" }), 14)).toEqual({});
    expect(readListStart(new URLSearchParams({ near: "3.1,101.6", km: "7" }), 14).near?.km).toBe(10);
  });
});
