import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { setCoachLink, coachForToken } from "../src/lib/coach-schedule";
import { attachCoach, coachById, retireCoach, saveCoach } from "../src/lib/coaching";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as recordRoute } from "../src/app/api/coach/[token]/record/route";
import { GET as registerRoute } from "../src/app/api/coach/[token]/register/route";
import { GET as feedRoute } from "../src/app/api/coach-calendar/[token]/route";
import CoachSchedulePage from "../src/app/coach/[token]/page";

/**
 * A coach the venue stopped (`retireCoach`) keeps no reach into its customers: their private page, record and
 * calendar feed answer as a link no longer in use, as every change at the link already did, while their lessons
 * already booked stand. Editing the coach again brings the same link back (commercial-readiness audit, VJ2).
 */

const today = todayISO();
let token: string;
let feed: string;
let lessonId: number;
let venueId: number;
let coachId: number;
const allWeek = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 6 * 60, until: 22 * 60 }));

beforeAll(async () => {
  const v = await createVenue({ name: "Retire Courts", area: "Cheras", address: "1 Jalan", phone: "0355551234", openMin: 6 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court A", sport: "tennis", offPeakRate: 40, peakRate: 40 });
  if (!c.ok) throw new Error("court");
  const a = await saveCoach(v.venue.id, { name: "Ana Leaver", sports: ["tennis"], rate: 80, hours: allWeek });
  if (!a.ok) throw new Error("coach");
  venueId = v.venue.id;
  coachId = a.coach.id;
  const link = (await setCoachLink(a.coach.id, v.venue.id, true))!.link!;
  token = link.pageUrl.split("/coach/")[1];
  feed = link.calendarUrl.split("/").pop()!;
  const made = await createBooking({ courtId: c.court.id, date: addDays(today, 3), hours: [9], name: "Pupil Private", phone: "0127700001" });
  if (!made.ok) throw new Error(made.error);
  lessonId = made.booking.id;
  expect(await attachCoach(made.booking.id, (await coachById(a.coach.id))!)).toMatchObject({ ok: true });
  // The manager presses Stop (DELETE /api/admin/coaches): the coach is retired.
  expect(await retireCoach(a.coach.id, v.venue.id)).toBe(true);
});

describe("a stopped coach's private link", () => {
  const page = async () => renderToStaticMarkup(await CoachSchedulePage({ params: Promise.resolve({ token }), searchParams: Promise.resolve({}) }));
  const record = () => recordRoute(new NextRequest(`http://localhost/api/coach/${token}/record`, { headers: { "x-forwarded-for": "198.51.100.7" } }), { params: Promise.resolve({ token }) });
  const feedToken = () => feed.replace(/\.ics.*$/, "").split("?")[0];
  const calendar = () => feedRoute(new NextRequest(`http://localhost/api/coach-calendar/${feedToken()}`), { params: Promise.resolve({ token: feedToken() }) });
  const register = () => registerRoute(new NextRequest(`http://localhost/api/coach/${token}/register?id=${lessonId}`, { headers: { "x-forwarded-for": "198.51.100.8" } }), { params: Promise.resolve({ token }) });

  it("shows no student, and the record, feed and register answer as a link no longer in use", async () => {
    expect(await coachForToken(token)).toBeNull();
    // The page is not found, as for a link that never was.
    await expect(page()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
    expect((await record()).status).toBe(404);
    const cal = await calendar();
    expect(cal.status).toBe(404);
    expect(await cal.text()).not.toContain("Pupil Private");
    expect((await register()).status).toBe(404);
    // The lesson itself stands.
    expect((await coachById(coachId))?.active).toBe(false);
  });

  it("works again, as the same link, once the coach is edited back", async () => {
    const back = await saveCoach(venueId, { id: coachId, name: "Ana Leaver", sports: ["tennis"], rate: 80, hours: allWeek });
    expect(back.ok).toBe(true);
    expect((await coachForToken(token))?.coach.active).toBe(true);
    expect(await page()).toContain("Pupil Private");
    expect((await record()).status).toBe(200);
    expect((await calendar()).status).toBe(200);
  });
});
