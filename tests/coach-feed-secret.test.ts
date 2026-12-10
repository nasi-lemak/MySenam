import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { coachCalendar, coachForFeed, coachForToken, coachLessons, feedToken, setCoachLink } from "../src/lib/coach-schedule";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { createResources } from "../src/lib/resources";
import { createVenue } from "../src/lib/store";
import { setHouseRules } from "../src/lib/house-rules";
import { addDays, todayISO } from "../src/lib/time";
import * as bookingsRoute from "../src/app/api/bookings/route";
import { GET as feedRoute } from "../src/app/api/coach-calendar/[token]/route";
import CoachSchedulePage from "../src/app/coach/[token]/page";

/**
 * A coach's calendar feed has its own, read-only secret (FAM-04 of the product redesign audit; migration 0392;
 * docs/features/programmes.md#a-coachs-own-schedule): the page's secret does not open the feed, the feed's opens no page, a new
 * link makes a new feed, and neither the feed nor the page carries a booking's code. Each lesson says who booked it, as they
 * declared themselves, and whether the student is under 18 by the birth year declared (FAM-24).
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
const at = (h: number) => h * 60;
let n = 0;
const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: at(8), until: at(21) }));

let venueId: number;
let coachId: number;
let token: string;
const codes: string[] = [];

async function adult(name: string) {
  const made = await registerUser({ name, email: `cf${++n}@feed.test`, phone: `0177${String(n).padStart(6, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

const feed = (secret: string) => feedRoute(new NextRequest(`http://localhost/api/coach-calendar/${secret}.ics`), { params: Promise.resolve({ token: `${secret}.ics` }) });
const page = async (secret: string) => renderToStaticMarkup(await CoachSchedulePage({ params: Promise.resolve({ token: secret }) }));

beforeAll(async () => {
  const v = await createVenue({ name: "Feed Hall", area: "Cheras", address: "1 Jalan Feed", phone: "0312359901", openMin: at(7), closeMin: at(23) });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  expect((await setHouseRules(venueId, { aheadDays: 45 })).ok).toBe(true);
  const r = await createResources({ venueId, sport: "badminton", name: "Court 1", offPeakRate: 20, peakRate: 20, capacity: 1 });
  if (!r.ok) throw new Error(r.error);
  const courtId = r.courts[0].id;
  const made = await saveCoach(venueId, { name: "Coach Kumar", sports: ["badminton"], rate: 40, hours });
  if (!made.ok) throw new Error(made.error);
  coachId = made.coach.id;
  token = (await setCoachLink(coachId, venueId, true))!.link!.pageUrl.split("/coach/")[1];

  // Priya books a lesson for Arjun, 11 by the birth year she declared; Devi books one for herself.
  const priya = await adult("Priya Raman");
  const arjun = await addManaged(priya.id, { displayName: "Arjun Raman", relationship: "parent", authority: true, birthYear: Number(day(0).slice(0, 4)) - 11 }, priya.name);
  if (!arjun.ok) throw new Error(arjun.error);
  const devi = await adult("Devi Nair");
  for (const [who, hour, extra] of [
    [priya, 9, { participantIds: [arjun.person.id] }],
    [devi, 11, {}],
  ] as const) {
    const res = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n}.1`, cookie: who.cookie },
        body: JSON.stringify({ name: who.name, phone: who.phone, courtId, date: day(3), start: at(hour), end: at(hour + 1), coachId, ...extra }),
      })
    );
    expect(res.status).toBe(201);
    codes.push(((await res.json()) as { booking: { code: string } }).booking.code);
  }
});

describe("the calendar feed's own secret", () => {
  it("opens the feed and nothing else; the page's secret no longer opens the feed", async () => {
    const secret = feedToken(token);
    expect(secret).not.toBe(token);
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const res = await feed(secret);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
    // The page's own secret is not a feed address any more.
    expect((await feed(token)).status).toBe(404);
    // The feed's secret opens no page and changes nothing: every write at the link is found by the page's secret.
    expect(await coachForToken(secret)).toBeNull();
    await expect(page(secret)).rejects.toThrow();
    expect((await coachForFeed(secret))!.coach.id).toBe(coachId);
  });

  it("is what the page links to, and a new link makes a new feed; the old feed stops with the old page", async () => {
    expect(await page(token)).toContain(`/api/coach-calendar/${feedToken(token)}.ics`);
    expect(await page(token)).not.toContain(`/api/coach-calendar/${token}.ics`);
    const fresh = (await setCoachLink(coachId, venueId, true))!.link!;
    const next = fresh.pageUrl.split("/coach/")[1];
    expect(fresh.calendarUrl).toBe(`https://book.example.my/api/coach-calendar/${feedToken(next)}.ics`);
    expect((await feed(feedToken(token))).status).toBe(404);
    expect((await feed(feedToken(next))).status).toBe(200);
    // Withdrawn: neither works.
    await setCoachLink(coachId, venueId, false);
    expect((await feed(feedToken(next))).status).toBe(404);
    token = (await setCoachLink(coachId, venueId, true))!.link!.pageUrl.split("/coach/")[1];
  });

  it("is set, for a link made before the feed had its own secret, the next time the coach's page is opened", async () => {
    await getDb().prepare("UPDATE coaches SET feed_hash = NULL WHERE id = ?").run(coachId);
    expect((await feed(feedToken(token))).status).toBe(404);
    expect(await page(token)).toContain(feedToken(token));
    expect((await feed(feedToken(token))).status).toBe(200);
  });
});

describe("no booking code at the coach's link", () => {
  it("neither the feed nor the page carries one: the day, time, court and student say which lesson", async () => {
    const ics = await (await feed(feedToken(token))).text();
    const html = await page(token);
    for (const code of codes) {
      expect(ics).not.toContain(code);
      expect(html).not.toContain(code);
    }
    expect(ics).toMatch(/UID:lesson-\d+@/);
    expect(ics).toContain("Court 1");
  });
});

describe("who booked a lesson, and a declared minor (FAM-24)", () => {
  it("says the booker's first name and declared role, and marks a student under 18 by the birth year declared", async () => {
    const lessons = await coachLessons(coachId, day(0), day(30));
    expect(lessons.map((l) => ({ student: l.student, bookedBy: l.bookedBy, declaredMinor: l.declaredMinor }))).toEqual([
      { student: "Arjun Raman", bookedBy: { name: "Priya", role: "parent" }, declaredMinor: true },
      { student: "Devi Nair", bookedBy: null, declaredMinor: false },
    ]);
    const html = await page(token);
    expect(html).toContain("Arjun Raman (under 18, declared) · Booked by Priya, parent");
    expect(html).toContain("Booker&#x27;s number:");
    expect(html).not.toContain("Devi Nair (under 18");
    const found = (await coachForFeed(feedToken(token)))!;
    expect(await coachCalendar(found, venueId, "en")).toContain("Arjun Raman (under 18\\, declared) · Booked by Priya\\, parent");
    // In each of the coach's languages.
    expect(await coachCalendar(found, venueId, "ms")).toContain("Ditempah oleh Priya\\, ibu bapa");
  });

  it("never invents a role: a booking for somebody with no declared relationship says only who booked it", async () => {
    const one = (await getDb().prepare("SELECT id FROM bookings WHERE coach_id = ? AND participant_id IS NOT NULL").get(coachId)) as { id: number };
    // As a booking staff made for them at the counter: no account booked it, so no relationship is on record.
    await getDb().prepare("UPDATE bookings SET user_id = NULL WHERE id = ?").run(one.id);
    const lesson = (await coachLessons(coachId, day(0), day(30))).find((l) => l.id === one.id)!;
    expect(lesson.bookedBy).toEqual({ name: "Priya", role: null });
    expect(await page(token)).toContain("Booked by Priya<");
  });
});
