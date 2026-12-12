import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { addTimeOff, retireCoach, saveCoach } from "../src/lib/coaching";
import { findCoaches, hasPublicCoaching, MOST_COACHES, type CoachFilter, type CoachPage, type PublicCoach } from "../src/lib/coach-finder";
import { setCoachChoice } from "../src/lib/lesson-coaches";
import { getDb } from "../src/lib/db";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET } from "../src/app/api/coaches/route";

/**
 * Coaching across venues, for the *Classes and coaching* page (DSC-24; docs/features/programmes.md#finding-coaching):
 * the coaches venues show on their own pages, at venues in public lists, with only what those pages show; by activity,
 * area or distance, and a day (those taking lessons that weekday and not off), each choice counted.
 */

const HOURS = (weekdays: number[]) => weekdays.map((weekday) => ({ weekday, from: 9 * 60, until: 18 * 60 }));
let bangsar: number;
let cheras: number;
let hidden: number;
let ana: number;
let ben: number;
let off: number;

async function venue(name: string, area: string, lat: number, lng: number) {
  const made = await createVenue({ name, area, address: `1 ${name}`, phone: "0322223333" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(lat, lng, made.venue.id);
  return made.venue.id;
}

async function coach(venueId: number, name: string, sports: string[], weekdays: number[], bio?: string, teaching?: unknown) {
  const saved = await saveCoach(venueId, { name, sports, rate: 80, hours: HOURS(weekdays), ...(bio ? { bio } : {}), ...(teaching ? { teaching } : {}) });
  if (!saved.ok) throw new Error(saved.error);
  return saved.coach.id;
}

const day = addDays(todayISO(), 3);
const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
const otherDay = (weekday + 1) % 7;

beforeAll(async () => {
  bangsar = await venue("Bangsar Racquet", "Bangsar", 3.13, 101.67);
  cheras = await venue("Cheras Hall", "Cheras", 3.09, 101.74);
  hidden = await venue("Condo Courts", "Bangsar", 3.13, 101.68);
  await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(hidden);
  ana = await coach(bangsar, "Ana Lim", ["tennis", "badminton"], [weekday], "Former state player.");
  ben = await coach(cheras, "Ben Tan", ["badminton"], [otherDay]);
  off = await coach(cheras, "Chin Off", ["badminton"], [weekday]);
  expect((await addTimeOff(off, { from: day, until: day })).ok).toBe(true);
  await coach(hidden, "Private Coach", ["tennis"], [weekday]);
  const gone = await coach(bangsar, "Gone Coach", ["tennis"], [weekday]);
  expect(await retireCoach(gone, bangsar)).toBe(true);
});

const ask = async (query: string) => (await GET(new NextRequest(`http://localhost/api/coaches${query}`))).json();
/** The first page of coaches for these choices. */
const firstPage = async (filter: CoachFilter = {}): Promise<PublicCoach[]> => (await findCoaches(filter)).coaches;

describe("finding coaching across venues", () => {
  it("lists the active coaches at venues in public lists, by venue and name, with only what a venue's page shows", async () => {
    const all = await firstPage();
    expect(all.map((c) => c.name)).toEqual(["Ana Lim", "Ben Tan", "Chin Off"]);
    const first = all[0];
    // What the venue's own page shows of a coach, and the venue: no link, hours, time off or anything else of theirs.
    expect(Object.keys(first).sort()).toEqual(["bio", "id", "name", "rate", "sports", "venueArea", "venueAssigns", "venueId", "venueName"]);
    expect(first).toMatchObject({ id: ana, name: "Ana Lim", bio: "Former state player.", sports: ["tennis", "badminton"], rate: 80, venueId: bangsar, venueName: "Bangsar Racquet", venueArea: "Bangsar", venueAssigns: false });
    expect(await hasPublicCoaching()).toBe(true);
  });

  it("on a storefront, only its own venues", async () => {
    expect((await firstPage({ venueIds: [cheras] })).map((c) => c.id)).toEqual([ben, off]);
    expect(await firstPage({ venueIds: [] })).toEqual([]);
    expect(await hasPublicCoaching([hidden])).toBe(false);
  });

  it("on a day, only those taking lessons that weekday and not off that day", async () => {
    expect((await firstPage({ date: day })).map((c) => c.id)).toEqual([ana]);
  });

  it("near a place, within the distance, nearest first, each saying how far", async () => {
    const near = await firstPage({ near: { lat: 3.13, lng: 101.67, km: 5 } });
    expect(near.map((c) => c.id)).toEqual([ana]);
    expect(near[0].distanceKm).toBe(0);
    const wider = await firstPage({ near: { lat: 3.13, lng: 101.67, km: 25 } });
    expect(wider.map((c) => c.id)).toEqual([ana, ben, off]);
  });

  it("says where the venue assigns the coach, so a lesson is booked for the activity", async () => {
    expect((await setCoachChoice(cheras, "venue")).ok).toBe(true);
    try {
      expect((await firstPage({ venueIds: [cheras] })).every((c) => c.venueAssigns)).toBe(true);
    } finally {
      await setCoachChoice(cheras, "customer");
    }
  });

  it("answers by activity and area, counting each choice with the others applied", async () => {
    const tennis = await ask("?sport=tennis");
    expect(tennis.coaches.map((c: PublicCoach) => c.id)).toEqual([ana]);
    // Every activity coached, counted in the area chosen (none here); every area, for the activity chosen.
    expect(tennis.sports).toEqual([
      { sport: "badminton", count: 3 },
      { sport: "tennis", count: 1 },
    ]);
    expect(tennis.areas).toEqual([{ area: "Bangsar", count: 1 }]);
    const cherasOnly = await ask("?area=Cheras");
    expect(cherasOnly.coaches.map((c: PublicCoach) => c.id)).toEqual([ben, off]);
    expect(cherasOnly.sports).toEqual([{ sport: "badminton", count: 2 }]);
    expect((await ask(`?date=${day}&sport=badminton`)).coaches.map((c: PublicCoach) => c.id)).toEqual([ana]);
    // Near a place, no areas to choose between.
    expect((await ask("?near=3.13,101.67&km=5")).areas).toEqual([]);
    expect(MOST_COACHES).toBeGreaterThan(0);
  });

  it("refuses what it does not understand", async () => {
    expect((await GET(new NextRequest("http://localhost/api/coaches?sport=quidditch"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?date=tomorrow"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?from=-1"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?from=two"))).status).toBe(400);
  });
});

describe("more coaches than one page (B142)", () => {
  it("reaches the 61st coach on the next page, saying how many match", async () => {
    const ampang = await venue("Ampang Squash", "Ampang", 3.15, 101.76);
    const ids: number[] = [];
    for (let i = 1; i <= MOST_COACHES + 1; i++) ids.push(await coach(ampang, `Squash Coach ${String(i).padStart(2, "0")}`, ["squash"], [weekday]));
    const first = await ask("?sport=squash");
    expect(first.coaches).toHaveLength(MOST_COACHES);
    expect(first.total).toBe(MOST_COACHES + 1);
    expect(first.next).toBe(MOST_COACHES);
    const second = await ask(`?sport=squash&from=${first.next}`);
    expect(second.coaches.map((c: PublicCoach) => c.id)).toEqual([ids.at(-1)]);
    expect(second.total).toBe(MOST_COACHES + 1);
    expect(second.next).toBeNull();
    // Every one reached once, by venue then name.
    expect([...first.coaches, ...second.coaches].map((c: PublicCoach) => c.id)).toEqual(ids);
  });
});

/**
 * What the venue says a coach teaches, as a choice (B142, the owner's decision of 11 December 2026: practical filters for
 * teaching languages, levels and age groups from the structured information; unknown stays unknown), and the kind of
 * lesson. Each matched only as said: a coach with nothing said for it is never found by it, and a level, an age group
 * and a kind of lesson asked together must all be said of the same activity, with an activity chosen or not.
 */
describe("finding coaches by what they teach (B142)", () => {
  let teach: number;
  let aida: number;
  let bala: number;
  let chen: number;
  let dina: number;
  const ids = async (filter: CoachFilter) => (await findCoaches({ venueIds: [teach], ...filter })).coaches.map((c) => c.id);
  beforeAll(async () => {
    teach = await venue("Teach Hall", "Teachton", 3.4, 101.4);
    const act = (sport: string, over: Record<string, unknown>) => ({ sport, levels: [], ageMin: null, ageMax: null, formats: [], ...over });
    aida = await coach(teach, "T1 Aida", ["tennis"], [weekday], undefined, { languages: ["en", "ms"], activities: [act("tennis", { levels: ["beginner"], ageMin: 6, ageMax: 12, formats: ["group"] })] });
    // Advanced adults one-to-one in tennis; beginners in groups in badminton: never an advanced badminton coach.
    bala = await coach(teach, "T2 Bala", ["tennis", "badminton"], [weekday], undefined, {
      languages: ["ta"],
      activities: [act("tennis", { levels: ["advanced"], ageMin: 18, formats: ["private"] }), act("badminton", { levels: ["beginner"], formats: ["group"] })],
    });
    // Nothing said at all: in the list, never found by any of these choices.
    chen = await coach(teach, "T3 Chen", ["tennis"], [otherDay]);
    // An oldest age only, no level: a child or a teen, never matched by a level.
    // Teaches in English and Cantonese, a language beyond the app's own four.
    dina = await coach(teach, "T4 Dina", ["tennis"], [weekday], undefined, { languages: ["en", "yue"], activities: [act("tennis", { ageMax: 15 })] });
  });

  it("finds by the language they teach in, as said", async () => {
    expect(await ids({})).toEqual([aida, bala, chen, dina]);
    expect(await ids({ language: "en" })).toEqual([aida, dina]);
    expect(await ids({ language: "ms" })).toEqual([aida]);
    expect(await ids({ language: "ta" })).toEqual([bala]);
    expect(await ids({ language: "zh" })).toEqual([]);
    // Any language on the list, not only the app's: Cantonese, as said of Dina alone.
    expect(await ids({ language: "yue" })).toEqual([dina]);
    expect(await ids({ language: "hi" })).toEqual([]);
  });

  it("finds by the kind of lesson they give, in the activity chosen or any they coach", async () => {
    expect(await ids({ format: "group" })).toEqual([aida, bala]);
    expect(await ids({ format: "group", sport: "tennis" })).toEqual([aida]);
    expect(await ids({ format: "group", sport: "badminton" })).toEqual([bala]);
    expect(await ids({ format: "private" })).toEqual([bala]);
    expect(await ids({ format: "semi_private" })).toEqual([]);
  });

  it("never puts one activity's level, ages or kind of lesson together with another's (beginner badminton and advanced tennis are not advanced badminton)", async () => {
    // With the activity chosen.
    expect(await ids({ level: "advanced", sport: "badminton" })).toEqual([]);
    expect(await ids({ level: "beginner", sport: "tennis", format: "group" })).toEqual([aida]);
    expect(await ids({ level: "advanced", sport: "tennis", format: "private" })).toEqual([bala]);
    expect(await ids({ level: "advanced", sport: "tennis", format: "group" })).toEqual([]);
    // With none chosen: every one asked must still be said of one activity, never put together from two.
    expect(await ids({ level: "advanced", format: "group" })).toEqual([]);
    expect(await ids({ level: "advanced", format: "private" })).toEqual([bala]);
    expect(await ids({ ages: "adults", format: "group" })).toEqual([]);
    expect(await ids({ ages: "adults", format: "private" })).toEqual([bala]);
    expect(await ids({ level: "beginner", ages: "adults", format: "group" })).toEqual([]);
    expect(await ids({ level: "beginner", format: "group" })).toEqual([aida, bala]);
    // Counted the same way: each activity, level, age group and kind of lesson only where the rest asked is said with it.
    const advanced = await findCoaches({ venueIds: [teach], level: "advanced" });
    expect(advanced.formats).toEqual([{ format: "private", count: 1 }]);
    expect(advanced.sports).toEqual([{ sport: "tennis", count: 1 }]);
    const group = await findCoaches({ venueIds: [teach], format: "group" });
    expect(group.levels).toEqual([{ level: "beginner", count: 2 }]);
    expect(group.ageGroups).toEqual([{ ages: "children", count: 1 }]);
    expect(group.sports).toEqual([
      { sport: "badminton", count: 1 },
      { sport: "tennis", count: 1 },
    ]);
    expect(group.total).toBe(2);
  });

  it("finds by a level they teach, in the activity chosen or any they coach", async () => {
    expect(await ids({ level: "beginner" })).toEqual([aida, bala]);
    expect(await ids({ level: "beginner", sport: "tennis" })).toEqual([aida]);
    expect(await ids({ level: "beginner", sport: "badminton" })).toEqual([bala]);
    expect(await ids({ level: "advanced" })).toEqual([bala]);
    expect(await ids({ level: "competitive" })).toEqual([]);
  });

  it("finds by an age group their said ages reach", async () => {
    expect(await ids({ ages: "children" })).toEqual([aida, dina]);
    expect(await ids({ ages: "teens" })).toEqual([dina]);
    expect(await ids({ ages: "adults" })).toEqual([bala]);
  });

  it("never finds a coach by what was not said of them, nor reads silence as teaching everybody", async () => {
    for (const filter of [
      { language: "en" }, { language: "ms" }, { language: "zh" }, { language: "ta" }, { language: "yue" },
      { level: "beginner" }, { level: "intermediate" }, { ages: "children" }, { ages: "teens" }, { ages: "adults" },
      { format: "private" }, { format: "semi_private" }, { format: "group" },
    ] as CoachFilter[])
      expect(await ids(filter)).not.toContain(chen);
    // Dina said no kind of lesson: found by none.
    for (const format of ["private", "semi_private", "group"] as const) expect(await ids({ format })).not.toContain(dina);
    // Dina said ages and no level: found by her ages, never by a level.
    for (const level of ["beginner", "intermediate", "advanced", "competitive"] as const) expect(await ids({ level })).not.toContain(dina);
    // Bala said beginners in badminton and adults in tennis: not a coach of adult beginners.
    expect(await ids({ level: "beginner", ages: "adults" })).toEqual([]);
    expect(await ids({ level: "advanced", ages: "adults" })).toEqual([bala]);
  });

  it("combines with the other choices, the total and every count taken with the others applied", async () => {
    expect(await ids({ language: "en", ages: "children", sport: "tennis", area: "Teachton" })).toEqual([aida, dina]);
    expect(await ids({ language: "en", level: "beginner" })).toEqual([aida]);
    expect(await ids({ language: "en", area: "Bangsar" })).toEqual([]);
    expect(await ids({ language: "en", date: day })).toEqual([aida, dina]);
    expect(await ids({ language: "ta", sport: "badminton", level: "beginner", ages: "children" })).toEqual([]);
    const none = await findCoaches({ venueIds: [teach] });
    expect(none.total).toBe(4);
    // Only values some coach has, each with how many, in their own order; nobody counted for what was not said.
    expect(none.languages).toEqual([
      { language: "en", count: 2 },
      { language: "ms", count: 1 },
      { language: "ta", count: 1 },
      { language: "yue", count: 1 },
    ]);
    expect(none.levels).toEqual([
      { level: "beginner", count: 2 },
      { level: "advanced", count: 1 },
    ]);
    expect(none.ageGroups).toEqual([
      { ages: "children", count: 2 },
      { ages: "teens", count: 1 },
      { ages: "adults", count: 1 },
    ]);
    expect(none.formats).toEqual([
      { format: "private", count: 1 },
      { format: "group", count: 2 },
    ]);
    const en = await findCoaches({ venueIds: [teach], language: "en" });
    expect(en.total).toBe(2);
    // The language's own chips are counted without it, so another can be chosen; the rest with it.
    expect(en.languages).toEqual(none.languages);
    expect(en.levels).toEqual([{ level: "beginner", count: 1 }]);
    expect(en.formats).toEqual([{ format: "group", count: 1 }]);
    expect(en.ageGroups).toEqual([
      { ages: "children", count: 2 },
      { ages: "teens", count: 1 },
    ]);
    expect(en.sports).toEqual([{ sport: "tennis", count: 2 }]);
    expect(en.areas).toEqual([{ area: "Teachton", count: 2 }]);
    // A level asked: an activity is counted only where the level is said of it.
    const beginner = await findCoaches({ venueIds: [teach], level: "beginner" });
    expect(beginner.sports).toEqual([
      { sport: "badminton", count: 1 },
      { sport: "tennis", count: 1 },
    ]);
    expect((await findCoaches({ venueIds: [teach], level: "advanced" })).sports).toEqual([{ sport: "tennis", count: 1 }]);
  });

  it("takes them on the address, refusing what it does not understand", async () => {
    expect((await ask("?lang=ta")).coaches.map((c: PublicCoach) => c.id)).toEqual([bala]);
    expect((await ask("?level=advanced&ages=adults")).coaches.map((c: PublicCoach) => c.id)).toEqual([bala]);
    expect((await ask("?lang=yue")).coaches.map((c: PublicCoach) => c.id)).toEqual([dina]);
    expect((await ask("?format=group&level=advanced")).coaches).toEqual([]);
    expect((await ask("?format=private&level=advanced")).coaches.map((c: PublicCoach) => c.id)).toEqual([bala]);
    for (const bad of ["?lang=xx", "?lang=English", "?level=all", "?ages=kids", "?format=crowd", "?format=all"]) expect((await GET(new NextRequest(`http://localhost/api/coaches${bad}`))).status).toBe(400);
  });
});

/** How many times the database is asked while `read` runs. */
async function queries<T>(read: () => Promise<T>): Promise<{ value: T; queries: number }> {
  const spy = vi.spyOn(getDb(), "prepare");
  try {
    return { value: await read(), queries: spy.mock.calls.length };
  } finally {
    spy.mockRestore();
  }
}

/** Every page of an answer, followed by `next` until none is left, each checked to say the same total. */
async function everyPage(query: string): Promise<{ ids: number[]; total: number; pages: number; first: Omit<CoachPage, "coaches" | "total" | "next"> }> {
  const first = await ask(query);
  const ids: number[] = first.coaches.map((c: PublicCoach) => c.id);
  let pages = 1;
  for (let next = first.next; next !== null; pages++) {
    const page = await ask(`${query}${query ? "&" : "?"}from=${next}`);
    expect(page.total).toBe(first.total);
    expect(page.coaches.length).toBeLessThanOrEqual(MOST_COACHES);
    ids.push(...page.coaches.map((c: PublicCoach) => c.id));
    next = page.next;
  }
  return { ids, total: first.total, pages, first };
}

describe("more coaches than were once read (B147)", () => {
  // 1,200 coaches of volleyball at three venues, 400 each, named in order, so venue then name is the order they were
  // made in. Every tenth is retired (the 5th, the 15th…); the odd ones take lessons on `weekday`, the even ones on `otherDay`; the 1,100th
  // alone also coaches table tennis. A private venue's 100 volleyball coaches are never listed nor counted.
  // What each is said to teach (B142), by its number `n` (`said` below): English for all but every 20th from the 3rd,
  // Malay for the even ones, Tamil for the 1,100th; for volleyball, a level (none said for every third, beginner, or
  // beginner and intermediate), ages (6–12, 16 and over, none, up to 10) and kinds of lesson (by `n % 5`: none,
  // one-to-one, groups, both, one-to-one and two or three); nothing at all for every 20th from the 7th. The 1,100th alone
  // also teaches table tennis: advanced adults in groups, which its volleyball (beginners, 6–12, no kind said) is not.
  const BULK = 1200;
  let made: { id: number; i: number; venue: number }[] = [];
  let farside: number;
  /** The three public arenas: asked as a storefront's own, so no coach of the other tests is among them. */
  let arenas: number[] = [];
  beforeAll(async () => {
    const venues = [await venue("Zulu Arena A", "Bulkton", 2.95, 101.5), await venue("Zulu Arena B", "Bulkton", 2.96, 101.5)];
    farside = await venue("Zulu Arena C", "Farside", 3.3, 101.9);
    venues.push(farside);
    arenas = [...venues];
    const condo = await venue("Zulu Condo", "Bulkton", 2.95, 101.51);
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(condo);
    made = (await getDb()
      .prepare(
        `INSERT INTO coaches (venue_id, name, sports, rate, active)
         SELECT (?::int[])[((i - 1) / 400) + 1], 'Bulk ' || lpad(i::text, 4, '0'),
                CASE WHEN i = 1100 THEN 'volleyball,table_tennis' ELSE 'volleyball' END, 50, CASE WHEN i % 10 = 5 THEN 0 ELSE 1 END
           FROM generate_series(1, ?::int) AS i
         RETURNING id, venue_id AS venue, substr(name, 6)::int AS i`
      )
      .all(venues, BULK)) as { id: number; i: number; venue: number }[];
    made.sort((a, b) => a.i - b.i);
    await getDb()
      .prepare("INSERT INTO coach_hours (coach_id, weekday, from_min, until_min) SELECT id, CASE WHEN substr(name, 6)::int % 2 = 1 THEN ?::int ELSE ?::int END, 540, 1080 FROM coaches WHERE name LIKE 'Bulk %'")
      .run(weekday, otherDay);
    await getDb()
      .prepare("INSERT INTO coaches (venue_id, name, sports, rate) SELECT ?, 'Hidden ' || i, 'volleyball', 50 FROM generate_series(1, 100) AS i")
      .run(condo);
    await getDb().exec(`
      UPDATE coaches SET teaching_languages = ARRAY['en'] WHERE name LIKE 'Hidden %';
      UPDATE coaches SET teaching_languages =
             (CASE WHEN substr(name, 6)::int % 20 = 3 THEN ARRAY[]::text[] ELSE ARRAY['en'] END)
          || (CASE WHEN substr(name, 6)::int % 2 = 0 THEN ARRAY['ms'] ELSE ARRAY[]::text[] END)
          || (CASE WHEN substr(name, 6)::int = 1100 THEN ARRAY['ta'] ELSE ARRAY[]::text[] END)
       WHERE name LIKE 'Bulk %';
      INSERT INTO coach_teaching (coach_id, sport, levels, age_min, age_max, formats)
      SELECT id, 'volleyball',
             CASE n % 3 WHEN 0 THEN ARRAY[]::text[] WHEN 1 THEN ARRAY['beginner'] ELSE ARRAY['beginner', 'intermediate'] END,
             CASE n % 4 WHEN 0 THEN 6 WHEN 1 THEN 16 END,
             CASE n % 4 WHEN 0 THEN 12 WHEN 3 THEN 10 END,
             CASE n % 5 WHEN 0 THEN ARRAY[]::text[] WHEN 1 THEN ARRAY['private'] WHEN 2 THEN ARRAY['group']
                        WHEN 3 THEN ARRAY['private', 'group'] ELSE ARRAY['private', 'semi_private'] END
        FROM (SELECT id, substr(name, 6)::int AS n FROM coaches WHERE name LIKE 'Bulk %') b
       WHERE n % 20 <> 7 AND NOT (n % 3 = 0 AND n % 4 = 2);
      INSERT INTO coach_teaching (coach_id, sport, levels, age_min, formats)
      SELECT id, 'table_tennis', ARRAY['advanced'], 18, ARRAY['group'] FROM coaches WHERE name = 'Bulk 1100';
    `);
  });

  const active = () => made.filter((c) => c.i % 10 !== 5);
  /** What coach `n` is said to teach, as the SQL above says it: null where nothing is said for volleyball. */
  const said = (n: number) => {
    const languages = [...(n % 20 === 3 ? [] : ["en"]), ...(n % 2 === 0 ? ["ms"] : []), ...(n === 1100 ? ["ta"] : [])];
    const levels = n % 3 === 0 ? [] : n % 3 === 1 ? ["beginner"] : ["beginner", "intermediate"];
    const [min, max] = [[6, 12], [16, null], [null, null], [null, 10]][n % 4];
    const formats = [[], ["private"], ["group"], ["private", "group"], ["private", "semi_private"]][n % 5];
    const row = n % 20 === 7 || (levels.length === 0 && min === null && max === null) ? null : { levels, min, max, formats };
    return { languages, row };
  };
  const reaches = (row: { min: number | null; max: number | null } | null, lo: number, hi: number) =>
    !!row && (row.min !== null || row.max !== null) && (row.min ?? 0) <= hi && (row.max ?? 99) >= lo;
  const GROUPS = { children: [0, 12], teens: [13, 17], adults: [18, 99] } as const;

  it("reaches every matching coach once, past the 500th and the 1,000th, in a fixed order, counting each exactly", async () => {
    const all = await everyPage("?sport=volleyball");
    const expected = active().map((c) => c.id);
    expect(expected).toHaveLength(1080);
    expect(all.total).toBe(1080);
    expect(all.ids).toHaveLength(1080);
    expect(new Set(all.ids).size).toBe(1080);
    // No gap, no repeat, by venue then name: the order they were made in.
    expect(all.ids).toEqual(expected);
    expect(all.pages).toBe(Math.ceil(1080 / MOST_COACHES));
    // The chips: every volleyball coach in reach, table tennis's one, each area's own.
    expect(all.first.sports).toContainEqual({ sport: "volleyball", count: 1080 });
    expect(all.first.sports).toContainEqual({ sport: "table_tennis", count: 1 });
    expect(all.first.areas).toEqual([
      { area: "Bulkton", count: 720 },
      { area: "Farside", count: 360 },
    ]);
  });

  it("finds the 1,100th coach by its activity, alone, on the first page", async () => {
    const tt = await ask("?sport=table_tennis");
    const target = made.find((c) => c.i === 1100)!;
    expect(tt.coaches.map((c: PublicCoach) => c.id)).toEqual([target.id]);
    expect(tt.total).toBe(1);
    expect(tt.next).toBeNull();
    expect(tt.coaches[0]).toMatchObject({ name: "Bulk 1100", venueId: farside, sports: ["volleyball", "table_tennis"] });
    expect(tt.areas).toEqual([{ area: "Farside", count: 1 }]);
  });

  it("applies the area and the day before the page, and counts with them", async () => {
    const date = await everyPage(`?sport=volleyball&area=Farside&date=${day}`);
    const expected = active().filter((c) => c.venue === farside && c.i % 2 === 1).map((c) => c.id);
    expect(expected).toHaveLength(160);
    expect(date.total).toBe(160);
    expect(date.ids).toEqual(expected);
    // Table tennis's one takes lessons on the other day: not counted on this one.
    expect(date.first.sports).toEqual([{ sport: "volleyball", count: 160 }]);
    expect(date.first.areas).toContainEqual({ area: "Farside", count: 160 });
  });

  it("near a place, only those within the distance, nearest first, every page in the same order", async () => {
    // Arenas A and B are 1.1 km apart; C is far away.
    const near = await everyPage("?sport=volleyball&near=2.95,101.5&km=5");
    const expected = [...active().filter((c) => c.i <= 400), ...active().filter((c) => c.i > 400 && c.i <= 800)].map((c) => c.id);
    expect(near.total).toBe(720);
    expect(near.ids).toEqual(expected);
    expect(near.first.areas).toEqual([]);
    const page = await findCoaches({ sport: "volleyball", near: { lat: 2.95, lng: 101.5, km: 5 } }, 400, MOST_COACHES);
    expect(page.coaches[0]).toMatchObject({ venueName: "Zulu Arena B", distanceKm: 1.1 });
  });

  it("asks the database the same few times for 1,200 coaches as for three", async () => {
    const few = await queries(() => findCoaches({ venueIds: [cheras] }));
    const many = await queries(() => findCoaches({ sport: "volleyball" }, 600));
    expect(many.value.coaches).toHaveLength(MOST_COACHES);
    expect(many.queries).toBe(few.queries);
    expect(many.queries).toBeLessThanOrEqual(5);
    // As many with every choice of what a coach teaches (B142).
    const chosen = await queries(() => findCoaches({ sport: "volleyball", language: "en", level: "beginner", ages: "adults" }, 60));
    expect(chosen.value.coaches).toHaveLength(MOST_COACHES);
    expect(chosen.queries).toBe(few.queries);
  });

  it("finds by the language a coach teaches in past the 500th and the 1,000th, counting each language exactly (B142)", async () => {
    const english = await everyPage("?sport=volleyball&lang=en");
    const expected = active().filter((c) => said(c.i).languages.includes("en"));
    expect(expected).toHaveLength(1020);
    expect(english.total).toBe(1020);
    // Every one once, in the same fixed order; never one with no language said (every 20th from the 3rd).
    expect(english.ids).toEqual(expected.map((c) => c.id));
    expect(english.pages).toBe(Math.ceil(1020 / MOST_COACHES));
    expect(english.ids).not.toContain(made.find((c) => c.i === 3)!.id);
    // Each language counted without the language chosen, the rest with it; the private venue's never.
    expect(english.first.languages).toEqual([
      { language: "en", count: 1020 },
      { language: "ms", count: 600 },
      { language: "ta", count: 1 },
    ]);
    const levelCount = (level: string) => expected.filter((c) => said(c.i).row?.levels.includes(level)).length;
    expect(english.first.levels).toEqual([
      { level: "beginner", count: levelCount("beginner") },
      { level: "intermediate", count: levelCount("intermediate") },
    ]);
    expect(levelCount("beginner")).toBeGreaterThan(500);
    expect(english.first.ageGroups).toEqual(
      (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((ages) => ({ ages, count: expected.filter((c) => reaches(said(c.i).row, GROUPS[ages][0], GROUPS[ages][1])).length }))
    );
    expect(english.first.sports).toContainEqual({ sport: "volleyball", count: 1020 });
  });

  it("finds by a level and an age group with the other choices, every page, never a coach who said nothing (B142)", async () => {
    const query = "?sport=volleyball&area=Bulkton&level=beginner&ages=adults";
    const found = await everyPage(query);
    const expected = active().filter((c) => c.venue !== farside && said(c.i).row?.levels.includes("beginner") && reaches(said(c.i).row, 18, 99));
    expect(expected.length).toBeGreaterThan(MOST_COACHES);
    expect(found.total).toBe(expected.length);
    expect(found.ids).toEqual(expected.map((c) => c.id));
    const silent = new Set(made.filter((c) => said(c.i).row === null).map((c) => c.id));
    expect(found.ids.some((id) => silent.has(id))).toBe(false);
    // Each area counted with the level and ages chosen, and the activity only where they are said of it.
    expect(found.first.areas).toEqual([
      { area: "Bulkton", count: expected.length },
      { area: "Farside", count: active().filter((c) => c.venue === farside && said(c.i).row?.levels.includes("beginner") && reaches(said(c.i).row, 18, 99)).length },
    ]);
    expect(found.first.sports).toEqual([{ sport: "volleyball", count: expected.length }]);
    // Beyond 500: every beginner, counted exactly with nothing else of what they teach asked.
    const beginners = await ask("?sport=volleyball&level=beginner");
    const allBeginners = active().filter((c) => said(c.i).row?.levels.includes("beginner"));
    expect(allBeginners.length).toBeGreaterThan(500);
    expect(beginners.total).toBe(allBeginners.length);
    expect(beginners.coaches.map((c: PublicCoach) => c.id)).toEqual(allBeginners.slice(0, MOST_COACHES).map((c) => c.id));
    // The 1,100th teaches beginners volleyball and says nothing of table tennis: table tennis has no beginner's coach.
    expect(said(1100).row?.levels).toContain("beginner");
    expect(beginners.sports.map((x: { sport: string }) => x.sport)).not.toContain("table_tennis");
    expect((await ask("?sport=volleyball")).sports).toContainEqual({ sport: "table_tennis", count: 1 });
  });

  it("finds by a kind of lesson with a level, both said of one activity, no activity chosen, past the 500th and the 1,000th (B142)", async () => {
    const found = await everyArenaPage({ format: "group", level: "beginner" });
    // The 1,100th teaches beginners (volleyball) and groups (table tennis), never beginners in groups: not found.
    const expected = active().filter((c) => said(c.i).row?.levels.includes("beginner") && said(c.i).row?.formats.includes("group"));
    expect(expected.length).toBeGreaterThan(MOST_COACHES * 3);
    expect(expected.some((c) => c.i > 500) && expected.some((c) => c.i > 1000)).toBe(true);
    expect(found.first.total).toBe(expected.length);
    expect(found.ids).toEqual(expected.map((c) => c.id));
    expect(found.ids).not.toContain(made.find((c) => c.i === 1100)!.id);
    // Each kind of lesson counted with the level, each level with the kind of lesson, each activity with both: exactly.
    const groupCount = (pick: (row: NonNullable<ReturnType<typeof said>["row"]>) => boolean) => active().filter((c) => !!said(c.i).row && pick(said(c.i).row!)).length;
    expect(found.first.formats).toEqual(
      (["private", "semi_private", "group"] as const)
        .map((format) => ({ format, count: groupCount((row) => row.levels.includes("beginner") && row.formats.includes(format)) }))
        .filter((f) => f.count > 0)
    );
    expect(found.first.levels).toEqual([
      { level: "beginner", count: expected.length },
      { level: "intermediate", count: groupCount((row) => row.levels.includes("intermediate") && row.formats.includes("group")) },
      // Table tennis's advanced groups, the 1,100th's: counted under advanced, never under beginner.
      { level: "advanced", count: 1 },
    ]);
    expect(found.first.sports).toEqual([{ sport: "volleyball", count: expected.length }]);
    // One-to-one alone, past 500: counted exactly, every page.
    const privately = await everyArenaPage({ format: "private" });
    const anyPrivate = active().filter((c) => said(c.i).row?.formats.includes("private"));
    expect(anyPrivate.length).toBeGreaterThan(500);
    expect(privately.first.total).toBe(anyPrivate.length);
    expect(privately.ids).toEqual(anyPrivate.map((c) => c.id));
    // The 1,100th's advanced groups are its table tennis: found there, never as advanced volleyball.
    const target = made.find((c) => c.i === 1100)!.id;
    expect((await ask("?level=advanced&format=group")).coaches.map((c: PublicCoach) => c.id)).toEqual([target]);
    expect((await ask("?level=advanced&format=group&sport=volleyball")).total).toBe(0);
    expect((await ask("?level=advanced&ages=adults&sport=table_tennis")).coaches.map((c: PublicCoach) => c.id)).toEqual([target]);
    expect((await ask("?level=beginner&sport=table_tennis")).total).toBe(0);
    expect((await queries(() => findCoaches({ format: "group", level: "beginner", ages: "children", language: "ms" }, 120))).queries).toBeLessThanOrEqual(5);
  });

  /** Every page of the arenas' coaches for these choices, `next` followed until none is left, each saying the same total. */
  async function everyArenaPage(filter: CoachFilter): Promise<{ ids: number[]; first: CoachPage }> {
    const first = await findCoaches({ venueIds: arenas, ...filter });
    const ids = first.coaches.map((c) => c.id);
    for (let next = first.next; next !== null; ) {
      const page = await findCoaches({ venueIds: arenas, ...filter }, next);
      expect(page.total).toBe(first.total);
      ids.push(...page.coaches.map((c) => c.id));
      next = page.next;
    }
    return { ids, first };
  }

  it("past the last page, nothing, still saying how many match", async () => {
    const past = await ask("?sport=volleyball&from=5000");
    expect(past).toMatchObject({ coaches: [], total: 1080, next: null });
  });
});

describe("the court's price beside the coach's fee (B148)", () => {
  it("says the venue's lowest configured rate for the activity, as a starting price, read with the page", async () => {
    const kepong = await venue("Kepong Courts", "Kepong", 3.21, 101.63);
    for (const [name, off, peak] of [["K1", 15, 25], ["K2", 18, 18]] as const)
      expect((await createCourt({ venueId: kepong, name, sport: "pickleball", offPeakRate: off, peakRate: peak })).ok).toBe(true);
    expect((await createCourt({ venueId: kepong, name: "T1", sport: "tennis", offPeakRate: 30, peakRate: 30 })).ok).toBe(true);
    const both = await coach(kepong, "Pick Coach", ["pickleball", "tennis"], [weekday]);
    const none = await coach(kepong, "Squash Only", ["squash"], [weekday]);
    const page = await findCoaches({ venueIds: [kepong] });
    // The coach's first activity, unless one is chosen: pickleball from RM15 (some time costs more).
    expect(page.coaches.find((c) => c.id === both)!.court).toEqual({ sport: "pickleball", from: 15, varies: true, unit: "whole", noun: "court" });
    const tennis = await findCoaches({ venueIds: [kepong], sport: "tennis" });
    expect(tennis.coaches.find((c) => c.id === both)!.court).toMatchObject({ sport: "tennis", from: 30 });
    // No court the venue books for the activity: no price, never a made-up one.
    expect(page.coaches.find((c) => c.id === none)).not.toHaveProperty("court");
    // The same reads with courts as without.
    expect((await queries(() => findCoaches({ venueIds: [kepong] }))).queries).toBe((await queries(() => findCoaches({ venueIds: [cheras] }))).queries);
  });
});
