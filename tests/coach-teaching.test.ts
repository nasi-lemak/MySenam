import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { findCoaches } from "../src/lib/coach-finder";
import { readTeaching } from "../src/lib/coach-teaching-shared";
import { coachById, listCoaches, saveCoach, type Coach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { setCoachChoice } from "../src/lib/lesson-coaches";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";
import * as coachesRoute from "../src/app/api/admin/coaches/route";

/**
 * What a venue says a coach prefers to teach (B142; docs/features/programmes.md#what-a-coach-teaches; migration 0396):
 * optional, per activity and coach, set on the coach's form by the venue's staff; shown on the public card where said,
 * nothing where not; never a condition of booking, and never a part of how the venue assigns a coach.
 */

vi.setConfig({ testTimeout: 60_000 });

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
const H = (h: number) => h * 60;
const HOURS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: H(8), until: H(20) }));
let venueId: number;
let managerCookie: string;
let ana: Coach;
let ben: Coach;
let n = 0;

const save = (body: Record<string, unknown>) =>
  coachesRoute.POST(
    new NextRequest("http://localhost/api/admin/coaches", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: managerCookie },
      body: JSON.stringify({ venueId, rate: 80, hours: HOURS, ...body }),
    })
  );

const lesson = (body: Record<string, unknown>) =>
  book(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.18.7.${++n}` },
      body: JSON.stringify({ name: `Learner ${n}`, phone: `01577${String(n).padStart(5, "0")}`, venueId, sport: "tennis", ...body }),
    })
  );

const TEACHING = {
  languages: ["en", "ms", "xx"],
  activities: [
    { sport: "tennis", levels: ["beginner", "intermediate", "all", "wizard"], ageMin: 8, ageMax: 12, formats: ["private", "group", "crowd"], specialities: "  footwork,   first serves ", qualifications: "National coaching level 1" },
    // Blank: nothing said of it, so nothing kept.
    { sport: "badminton", levels: [], ageMin: null, ageMax: "", formats: [], specialities: " ", qualifications: "" },
    // Not an activity the coach coaches: dropped.
    { sport: "squash", levels: ["advanced"] },
  ],
};

beforeAll(async () => {
  const v = await createVenue({ name: "Teach Club", area: "Damansara", address: "1 Jalan Ajar", phone: "0322227777" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  await getDb().prepare("UPDATE venues SET lat = 3.15, lng = 101.62 WHERE id = ?").run(venueId);
  for (const c of ["Court 1", "Court 2"]) expect((await createCourt({ venueId, name: c, sport: "tennis", offPeakRate: 20, peakRate: 20 })).ok).toBe(true);
  const a = await createAdmin({ name: "Tia Manager", email: "tia@teach.test", password: "a long enough password", venueId, role: "manager" });
  if (!a.ok) throw new Error(a.error);
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(a.admin.id)).token}`;
  const first = await saveCoach(venueId, { name: "Ana Lim", sports: ["tennis", "badminton"], rate: 80, hours: HOURS });
  const second = await saveCoach(venueId, { name: "Ben Tan", sports: ["tennis"], rate: 60, hours: HOURS });
  if (!first.ok || !second.ok) throw new Error("coach");
  ana = first.coach;
  ben = second.coach;
});

const card = async (id: number) => (await findCoaches({ venueIds: [venueId] })).coaches.find((c) => c.id === id)!;

describe("a coach with nothing said", () => {
  it("has no teaching at all: not on the staff's list, not on the card, never 'all levels'", async () => {
    expect((await coachById(ben.id))!.teaching).toBeUndefined();
    const shown = await card(ben.id);
    expect(shown).not.toHaveProperty("teaching");
    expect(JSON.stringify(shown)).not.toMatch(/all|beginner/i);
  });
});

describe("what the venue says a coach prefers to teach", () => {
  it("is saved from the coach's form as said, unknown values dropped rather than widened, blank activities not kept", async () => {
    const res = await save({ id: ana.id, name: "Ana Lim", sports: ["tennis", "badminton"], teaching: TEACHING });
    expect(res.status).toBe(200);
    const said = {
      languages: ["en", "ms"],
      activities: [{ sport: "tennis", levels: ["beginner", "intermediate"], ageMin: 8, ageMax: 12, formats: ["private", "group"], specialities: "footwork, first serves", qualifications: "National coaching level 1" }],
    };
    expect((await res.json()).coach.teaching).toEqual(said);
    expect((await listCoaches(venueId)).find((c) => c.id === ana.id)!.teaching).toEqual(said);
    // On the public card as the venue said it: the same, and nothing of Ben's.
    expect((await card(ana.id)).teaching).toEqual(said);
    expect(await card(ben.id)).not.toHaveProperty("teaching");
  });

  it("refuses ages that are not whole years or run backwards, changing nothing", async () => {
    const before = (await coachById(ana.id))!.teaching;
    for (const bad of [{ ageMin: 12, ageMax: 8 }, { ageMin: -1 }, { ageMax: 140 }, { ageMin: 7.5 }]) {
      const res = await save({ id: ana.id, name: "Ana Lim", sports: ["tennis"], teaching: { activities: [{ sport: "tennis", ...bad }] } });
      expect(res.status).toBe(400);
    }
    expect((await coachById(ana.id))!.teaching).toEqual(before);
  });

  it("stands when the coach is saved without it, and goes with an activity they no longer coach", async () => {
    const kept = await saveCoach(venueId, { id: ana.id, name: "Ana Lim", sports: ["tennis", "badminton"], rate: 80, hours: HOURS });
    expect(kept.ok && kept.coach.teaching?.activities.map((a) => a.sport)).toEqual(["tennis"]);
    const dropped = await saveCoach(venueId, { id: ana.id, name: "Ana Lim", sports: ["badminton"], rate: 80, hours: HOURS });
    // Only the languages are left: they are the coach's, in any activity.
    expect(dropped.ok && dropped.coach.teaching).toEqual({ languages: ["en", "ms"], activities: [] });
    const back = await save({ id: ana.id, name: "Ana Lim", sports: ["tennis", "badminton"], teaching: TEACHING });
    expect(back.status).toBe(200);
  });

  it("is cleared by saving it blank", async () => {
    const clear = await save({ id: ben.id, name: "Ben Tan", sports: ["tennis"], teaching: { languages: ["ta"], activities: [{ sport: "tennis", levels: ["advanced"] }] } });
    expect((await clear.json()).coach.teaching).toEqual({ languages: ["ta"], activities: [{ sport: "tennis", levels: ["advanced"], ageMin: null, ageMax: null, formats: [], specialities: null, qualifications: null }] });
    const blank = await save({ id: ben.id, name: "Ben Tan", sports: ["tennis"], teaching: { languages: [], activities: [] } });
    expect((await blank.json()).coach.teaching).toBeUndefined();
    expect(await card(ben.id)).not.toHaveProperty("teaching");
  });

  it("keeps the strings short and refuses nothing it can drop", () => {
    const read = readTeaching({ activities: [{ sport: "tennis", specialities: "x".repeat(500), qualifications: "y".repeat(500) }] }, ["tennis"]);
    expect(read.ok && read.value.activities[0].specialities).toHaveLength(120);
    expect(read.ok && read.value.activities[0].qualifications).toHaveLength(200);
    expect(readTeaching("nonsense", ["tennis"])).toEqual({ ok: true, value: { languages: [], activities: [] } });
  });
});

describe("preferences, not rules", () => {
  it("never refuse a lesson: a coach who prefers juniors 8–12 is booked for anybody, at any level", async () => {
    // Ana prefers beginners and intermediates aged 8 to 12; an adult books her, and nothing asks their age or level.
    const res = await lesson({ date: day(3), start: H(9), end: H(10), coachId: ana.id });
    expect(res.status).toBe(201);
  });

  it("leave the venue's assigning of a coach as it was: the fewest lessons that day, then the lowest id", async () => {
    expect((await setCoachChoice(venueId, "venue")).ok).toBe(true);
    try {
      // Ana (the lower id, who prefers juniors) is given the first lesson that day, Ben the next, as before teaching was said.
      const date = day(4);
      const first = await lesson({ date, start: H(9), end: H(10), assignCoach: true });
      expect(first.status).toBe(201);
      expect((await first.json()).booking.coachId).toBe(ana.id);
      const second = await lesson({ date, start: H(11), end: H(12), assignCoach: true });
      expect((await second.json()).booking.coachId).toBe(ben.id);
    } finally {
      await setCoachChoice(venueId, "customer");
    }
  });
});
