import { beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import * as bookingsRoute from "../src/app/api/bookings/route";
import { GET as summaryRoute } from "../src/app/api/my/summary/route";
import { GET as familyRoute } from "../src/app/api/my/family/route";
import { setCoachEmail } from "../src/lib/coach-schedule";
import { reviewGuardian } from "../src/lib/guardian-requests";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { accountAgenda } from "../src/lib/agenda-reads";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { familySessions } from "../src/lib/family-bookings";
import { openGame } from "../src/lib/games";
import { addManaged, editManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { myMatches } from "../src/lib/my-matches";
import { saveProfile } from "../src/lib/player-profiles";
import { createBooking, createClassSessions, createCourt, createVenue, enrolPeople, listUserBookings, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, makeDraw, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import { answer, challenge, createLadder, join as joinLadder } from "../src/lib/ladders";

/**
 * What a person's agenda is read from (lib/agenda-reads.ts; docs/features/booking.md#your-agenda; PLY-13): the account's
 * own bookings and who takes part in them, a child's sessions somebody else booked (to a live guardian only), open
 * games they host or play in, and competition matches with a time; clashes for the same person marked; in a fixed number
 * of queries however much there is; and carried in the account's summary, so the page asks nothing more for it.
 */

vi.setConfig({ testTimeout: 60_000 });

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
let n = 0;
let venueId: number;
let ownerId: number;
const courts: number[] = [];

async function account(name: string): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `agenda${n}@agenda.test`, phone: `01688${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now'), phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function book(who: User, court: number, k: number, hour: number) {
  const made = await createBooking({ courtId: court, date: day(k), hours: [hour], name: who.name, phone: who.phone, userId: who.id });
  if (!made.ok) throw new Error(JSON.stringify(made));
  return made.booking;
}

async function aClass(k: number, hour: number, name: string) {
  const room = await createCourt({ venueId, name: `Pool ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name, instructor: "Coach Lim", date: day(k), start: H(hour), end: H(hour + 1), capacity: 8, price: 15, weeks: 1 });
  if (!made.ok) throw new Error(made.error);
  return made.classes[0];
}

async function child(of: User, name: string) {
  const made = await addManaged(of.id, { displayName: name, relationship: "parent", authority: true }, of.name);
  if (!made.ok) throw new Error(made.error);
  return made.person;
}

async function coGuardian(of: User, childId: number, who: User) {
  const { code } = (await createInvite(of, childId, "guardian")) as { code: string };
  const accepted = await acceptInvite(who, { code, relationship: "parent", authority: true });
  if (!accepted.ok) throw new Error(JSON.stringify(accepted));
}

async function hostGame(host: User, k: number, hour: number) {
  const b = await book(host, courts[1], k, hour);
  const g = await openGame(host.id, { bookingCode: b.code, spots: 3, level: null, share: 5, autoAccept: true });
  if (!g.ok) throw new Error(g.error);
  return { game: g.game, booking: b };
}

async function tournamentMatch(player: User, rival: User, k: number) {
  const t = await createTournament(
    { venueId, name: `Agenda Open ${++n}`, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day(k), endsOn: day(k), startHour: 9, endHour: 21, courtIds: courts } as TournamentInput,
    ownerId
  );
  if (!t.ok) throw new Error(t.error);
  for (const p of [player, rival]) expect(await enter(p, t.value.id)).toMatchObject({ ok: true });
  expect(await makeDraw(t.value.id, () => 0.3)).toMatchObject({ ok: true });
  return { id: t.value.id, match: (await tournamentDetail(t.value.id))!.matches.find((x) => x.a !== null && x.b !== null)! };
}

/** An accepted ladder challenge at an agreed time, the account the one challenging. */
async function ladderChallenge(me: User, top: User, k: number, hour: number) {
  const l = await createLadder({ venueId, name: `Agenda Ladder ${++n}`, sport: "badminton", teamSize: 1, level: null }, ownerId);
  if (!l.ok) throw new Error(l.error);
  const a = await joinLadder(top, l.value.id, { adult: true });
  const b = await joinLadder(me, l.value.id, { adult: true });
  if (!a.ok || !b.ok) throw new Error("join");
  const c = await challenge(me.id, l.value.id, b.value.playerId, a.value.playerId, { onDate: day(k), minute: H(hour) });
  if (!c.ok) throw new Error(c.error);
  const accepted = await answer(top.id, c.value.id, { accept: true });
  if (!accepted.ok) throw new Error(accepted.error);
  return { ladderId: l.value.id, challengeId: c.value.id };
}

const agendaOf = async (who: User) => accountAgenda(who.id, await listUserBookings(who.id));

async function queries<T>(read: () => Promise<T>): Promise<{ value: T; queries: number }> {
  const spy = vi.spyOn(getDb(), "prepare");
  try {
    const value = await read();
    return { value, queries: spy.mock.calls.length };
  } finally {
    spy.mockRestore();
  }
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const made = await createVenue({ name: "Agenda Hall", area: "Bangsar", address: "1 Jalan Masa", phone: "0322220099" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("a person's agenda", () => {
  it("lists their bookings, a child's class another guardian booked, a game they joined and a tournament match, in time order, each for whom", async () => {
    const mum = await account("Mum");
    const dad = await account("Dad");
    const arjun = await child(mum, "Arjun Kumar");
    await coGuardian(mum, arjun.id, dad);

    // Day 3: the father puts Arjun in a 17:00 class; the mother books a court at 17:00 and one at 18:00, and joins a 17:00 game.
    const swim = await aClass(3, 17, "Junior swim");
    const enrolled = await enrolPeople({ classId: swim.id, name: dad.name, phone: dad.phone, userId: dad.id, people: [{ id: arjun.id, name: arjun.displayName }] });
    if (!enrolled.ok) throw new Error("enrol");
    const court5 = await book(mum, courts[0], 3, 17);
    const court6 = await book(mum, courts[0], 3, 18);
    const host = await account("Host");
    const { game } = await hostGame(host, 3, 17);
    expect(await joinReviewed(mum, game.id)).toMatchObject({ ok: true });
    // Day 5: a tournament match.
    const rival = await account("Rival");
    const { id: tId, match } = await tournamentMatch(mum, rival, 5);

    const items = await agendaOf(mum);
    const familyKey = `booking-${(await getDb().prepare("SELECT booking_id FROM booking_participants WHERE participant_id = ?").get(arjun.id) as { booking_id: number }).booking_id}`;
    // The two that start and end together are in a fixed order (by key), the rest by time.
    expect(items.map((i) => i.key)).toEqual([...[`booking-${court5.id}`, familyKey].sort(), `game-${game.id}`, `booking-${court6.id}`, `tournament-${match.id}`]);
    const byKey = new Map(items.map((i) => [i.key, i]));
    expect(byKey.get(familyKey)).toMatchObject({ kind: "class", classTitle: "Junior swim", people: [{ key: `p${arjun.id}`, name: "Arjun Kumar" }], link: `/my-booking#family-session-${familyKey.slice(8)}` });
    expect(byKey.get(`booking-${court5.id}`)).toMatchObject({ kind: "court", court: "Court 1", venueName: "Agenda Hall", people: [{ key: "me", name: null }], link: `/account#booking-${court5.id}` });
    expect(byKey.get(`game-${game.id}`)).toMatchObject({ kind: "game", hosting: false, court: "Court 2", link: `/games?game=${game.id}`, startMin: H(17), endMin: H(18) });
    expect(byKey.get(`tournament-${match.id}`)).toMatchObject({ kind: "match", event: expect.stringContaining("Agenda Open"), date: day(5), link: `/tournaments/${tId}#match-${match.id}`, people: [{ key: "me" }] });

    // The mother's court and the game she joined are at the same time: both marked. Arjun's class is his, not a clash for her;
    // her 18:00 court starts as the others end, and does not clash.
    expect(byKey.get(`booking-${court5.id}`)!.clashes).toEqual([{ key: `game-${game.id}`, people: [{ key: "me", name: null }] }]);
    expect(byKey.get(`game-${game.id}`)!.clashes.map((c) => c.key)).toEqual([`booking-${court5.id}`]);
    expect(byKey.get(familyKey)!.clashes).toEqual([]);
    expect(byKey.get(`booking-${court6.id}`)!.clashes).toEqual([]);

    // The host's own booking and the game on it are one item, saying he hosts it: never a clash with itself.
    const hosts = await agendaOf(host);
    expect(hosts.map((i) => [i.kind, i.hosting, i.clashes.length])).toEqual([["court", true, 0]]);

    // The father booked Arjun's class: on his agenda it is his booking, for Arjun.
    const dads = await agendaOf(dad);
    expect(dads.map((i) => [i.key, i.people.map((p) => p.name)])).toEqual([[familyKey, ["Arjun Kumar"]]]);
  });

  it("gives a child's items to a live guardian only: not to a stranger, the other side of a game, or a guardian whose relationship ended", async () => {
    const mum = await account("Guardian");
    const step = await account("Stepdad");
    const stranger = await account("Stranger");
    const aisha = await child(mum, "Aisha Rahman");
    await coGuardian(mum, aisha.id, step);
    const swim = await aClass(4, 10, "Junior swim B");
    const enrolled = await enrolPeople({ classId: swim.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: aisha.id, name: aisha.displayName }] });
    if (!enrolled.ok) throw new Error("enrol");

    expect((await agendaOf(mum)).map((i) => i.people.map((p) => p.name))).toEqual([["Aisha Rahman"]]);
    expect((await agendaOf(step)).map((i) => i.people.map((p) => p.name))).toEqual([["Aisha Rahman"]]);
    expect(JSON.stringify(await agendaOf(stranger))).not.toContain("Aisha");
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(aisha.id, step.id)) as { id: number };
    expect(await revokeGuardianship(g.id, { userId: step.id, name: step.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await agendaOf(step)).toEqual([]);
  });

  it("shows a child's lesson the other guardian booked as a lesson, with its coach, as on the booker's own (B144)", async () => {
    const mum = await account("Lesson Mum");
    const dad = await account("Lesson Dad");
    const amani = await child(mum, "Amani Lesson");
    await coGuardian(mum, amani.id, dad);
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: H(8), until: H(21) }));
    const coach = await saveCoach(venueId, { name: "Coach Ana", sports: ["badminton"], rate: 40, hours });
    if (!coach.ok) throw new Error(coach.error);
    // The father books Amani a lesson with Coach Ana.
    const res = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.88.1.1", cookie: dad.cookie },
        body: JSON.stringify({ name: dad.name, phone: dad.phone, courtId: courts[0], date: day(6), start: H(16), end: H(17), coachId: coach.coach.id, participantIds: [amani.id] }),
      })
    );
    expect(res.status).toBe(201);
    const { booking } = (await res.json()) as { booking: { id: number } };
    // On the mother's agenda: a lesson with its coach, for Amani, not a court.
    const mine = (await agendaOf(mum)).find((i) => i.key === `booking-${booking.id}`);
    expect(mine).toMatchObject({ kind: "lesson", coachName: "Coach Ana", court: "Court 1", people: [{ key: `p${amani.id}`, name: "Amani Lesson" }] });
    // The same as on the father's, who booked it.
    expect((await agendaOf(dad)).find((i) => i.key === `booking-${booking.id}`)).toMatchObject({ kind: "lesson", coachName: "Coach Ana" });
    expect((await familySessions(mum.id)).find((x) => x.bookingId === booking.id)).toMatchObject({ coachName: "Coach Ana", classTitle: null });
  });

  it("shows a co-guardian the lesson and its coach's name whoever booked it, re-checking the guardianship at each read, with nothing private (B144)", async () => {
    const mum = await account("Booking Mum");
    const dad = await account("Other Dad");
    const kid = await child(mum, "Nadia Lesson");
    await coGuardian(mum, kid.id, dad);
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: H(8), until: H(21) }));
    const coach = await saveCoach(venueId, { name: "Coach Farah", sports: ["badminton"], rate: 45, hours });
    if (!coach.ok) throw new Error(coach.error);
    // The coach's own contact details, which the venue keeps: never shown to a customer.
    expect(await setCoachEmail(coach.coach.id, venueId, "farah.private@coach.test")).toEqual({ ok: true });
    // The mother books Nadia a lesson with Coach Farah, and pays it.
    const res = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.88.1.2", cookie: mum.cookie },
        body: JSON.stringify({ name: mum.name, phone: mum.phone, email: mum.email, courtId: courts[1], date: day(6), start: H(18), end: H(19), coachId: coach.coach.id, participantIds: [kid.id] }),
      })
    );
    expect(res.status).toBe(201);
    const { booking } = (await res.json()) as { booking: { id: number; code: string } };
    expect((await setPaymentStatus(booking.code, true, "cash")).ok).toBe(true);
    const familyOf = async (who: User & { cookie: string }) =>
      (await familyRoute(new NextRequest("http://localhost/api/my/family", { headers: { cookie: who.cookie } }))).json();

    // The father, a current guardian: the lesson, for Nadia, with the coach by the name the venue shows.
    const seen = (await agendaOf(dad)).find((i) => i.key === `booking-${booking.id}`);
    expect(seen).toMatchObject({ kind: "lesson", coachName: "Coach Farah", people: [{ key: `p${kid.id}`, name: "Nadia Lesson" }] });
    const family = await familyOf(dad);
    expect(family.sessions.find((x: { bookingId: number }) => x.bookingId === booking.id)).toMatchObject({ coachName: "Coach Farah", bookedByYou: false, names: ["Nadia Lesson"] });
    // Nothing of the mother's account or payment, nor the coach's contact details, in what the father is sent.
    const sent = JSON.stringify([seen, family, (await agendaOf(dad)).filter((i) => i.key === `booking-${booking.id}`)]);
    for (const secret of [mum.email, mum.phone, mum.name, booking.code, "farah.private@coach.test"]) expect(sent).not.toContain(secret);
    expect(sent).not.toMatch(/"(email|phone|code|price|totalPrice|coachFee|coachRate|paid|payment\w*|userId|bookedBy\w*Name)"/i);

    // Nothing of the mother's other bookings: her own court, and her own lesson with the same coach, stay hers alone.
    const ownCourt = await book(mum, courts[0], 12, 10);
    const ownLesson = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.88.1.3", cookie: mum.cookie },
        body: JSON.stringify({ name: mum.name, phone: mum.phone, email: mum.email, courtId: courts[1], date: day(12), start: H(12), end: H(13), coachId: coach.coach.id }),
      })
    );
    expect(ownLesson.status).toBe(201);
    const ownLessonId = ((await ownLesson.json()) as { booking: { id: number } }).booking.id;
    expect((await agendaOf(mum)).map((i) => i.key)).toEqual(expect.arrayContaining([`booking-${ownCourt.id}`, `booking-${ownLessonId}`]));
    const fathers = await agendaOf(dad);
    for (const id of [ownCourt.id, ownLessonId]) expect(fathers.map((i) => i.key)).not.toContain(`booking-${id}`);
    expect((await familyOf(dad)).sessions.map((x: { bookingId: number }) => x.bookingId)).toEqual([booking.id]);

    // Paused for a manager's review: at the next read, nothing of Nadia's; confirmed again, the lesson is back.
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid.id, dad.id)) as { id: number };
    expect(await reviewGuardian({ owner: true }, { id: null, name: "Platform owner" }, kid.id, g.id, "suspend", "Reported as a mistake")).toEqual({ ok: true });
    expect(JSON.stringify(await agendaOf(dad))).not.toContain("Nadia");
    expect(JSON.stringify(await familyOf(dad))).not.toContain("Nadia");
    expect(JSON.stringify(await familyOf(dad))).not.toContain("Coach Farah");
    expect(await reviewGuardian({ owner: true }, { id: null, name: "Platform owner" }, kid.id, g.id, "confirm", "Checked")).toEqual({ ok: true });
    expect((await familySessions(dad.id)).map((x) => x.bookingId)).toContain(booking.id);

    // Archived by the father: nothing of Nadia's at the next read; brought back, the lesson and its coach again.
    expect(await editManaged(dad.id, kid.id, { archived: true }, dad.name)).toMatchObject({ ok: true });
    expect(JSON.stringify(await agendaOf(dad))).not.toContain("Coach Farah");
    expect((await familyOf(dad)).sessions).toEqual([]);
    expect(await editManaged(dad.id, kid.id, { archived: false }, dad.name)).toMatchObject({ ok: true });
    expect((await familySessions(dad.id)).find((x) => x.bookingId === booking.id)).toMatchObject({ coachName: "Coach Farah" });

    // Revoked: nothing, on the agenda or the family's sessions, while the mother still sees her booking.
    expect(await revokeGuardianship(g.id, { userId: dad.id, name: dad.name }, "Moved away")).toMatchObject({ ok: true });
    expect(JSON.stringify(await agendaOf(dad))).not.toContain("Coach Farah");
    expect((await familyOf(dad)).sessions).toEqual([]);
    expect((await agendaOf(mum)).find((i) => i.key === `booking-${booking.id}`)).toMatchObject({ kind: "lesson", coachName: "Coach Farah" });
  });

  it("is read in the same few queries however many bookings, children, games and matches there are", async () => {
    const me = await account("Busy");
    const kid = await child(me, "Kid One");
    const host = await account("Busy Host");
    const rival = await account("Busy Rival");
    const swim = await aClass(6, 9, "Junior swim C");
    const enrolled = await enrolPeople({ classId: swim.id, name: me.name, phone: me.phone, userId: me.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!enrolled.ok) throw new Error("enrol");
    await book(me, courts[0], 6, 12);
    const first = await hostGame(host, 6, 14);
    expect(await joinReviewed(me, first.game.id)).toMatchObject({ ok: true });
    await tournamentMatch(me, rival, 8);
    const ladder = await ladderChallenge(me, rival, 8, 19);
    const few = await queries(() => agendaOf(me));
    expect(few.value).toHaveLength(5);
    expect(few.value.find((i) => i.kind === "challenge")).toMatchObject({ key: `ladder-${ladder.challengeId}`, date: day(8), startMin: H(19), link: `/ladders/${ladder.ladderId}#challenge-${ladder.challengeId}` });

    // More of everything: three more bookings, a second child with a class, two more games and another tournament.
    for (const hour of [9, 10, 11]) await book(me, courts[0], 7, hour);
    const kid2 = await child(me, "Kid Two");
    const swim2 = await aClass(7, 15, "Junior swim D");
    const again = await enrolPeople({ classId: swim2.id, name: me.name, phone: me.phone, userId: me.id, people: [{ id: kid2.id, name: kid2.displayName }] });
    if (!again.ok) throw new Error("enrol");
    for (const hour of [16, 17]) {
      const more = await hostGame(host, 7, hour);
      expect(await joinReviewed(me, more.game.id)).toMatchObject({ ok: true });
    }
    await tournamentMatch(me, rival, 9);
    await ladderChallenge(me, rival, 9, 20);
    const many = await queries(() => agendaOf(me));
    expect(many.value.length).toBeGreaterThan(few.value.length + 5);
    // Only the agenda's own reads: listUserBookings is the account page's, read once already.
    const bookings = await listUserBookings(me.id);
    const own = await queries(() => accountAgenda(me.id, bookings));
    // 15 here: bookings' people, family, games; three for tournaments, eight for ladders, one for teams (two with a team).
    expect(own.queries).toBeLessThanOrEqual(16);
    expect((await queries(() => accountAgenda(me.id, bookings))).queries).toBe(own.queries);
    expect(many.queries).toBe(few.queries);
  });
});

describe("which matches are mine: one answer for the agenda and Your matches (B145)", () => {
  it("lists the same matches with a time in both", async () => {
    const me = await account("Both Lists");
    const rival = await account("Both Rival");
    const top = await account("Both Top");
    const { match } = await tournamentMatch(me, rival, 10);
    const ladder = await ladderChallenge(me, top, 10, 20);
    const agenda = (await agendaOf(me)).filter((i) => i.kind === "match" || i.kind === "challenge" || i.kind === "fixture");
    const matches = (await myMatches(me.id)).filter((m) => m.date !== null && m.startMin !== null);
    expect(agenda.map((i) => i.key).sort()).toEqual([`ladder-${ladder.challengeId}`, `tournament-${match.id}`]);
    expect(matches.map((m) => m.key).sort()).toEqual(agenda.map((i) => i.key).sort());
    // At the same day and time in both.
    for (const m of matches) {
      const i = agenda.find((x) => x.key === m.key)!;
      expect([i.date, i.startMin]).toEqual([m.date, m.startMin]);
    }
  });

  it("reads no competition of the account's with nothing open in Your matches", async () => {
    const me = await account("Many Ladders");
    const top = await account("Many Top");
    await ladderChallenge(me, top, 11, 20);
    const few = await queries(() => myMatches(me.id));
    expect(few.value.map((m) => m.kind)).toEqual(["ladder"]);
    // Three more ladders the account plays on, with no challenge open: nothing more is read for them.
    for (let i = 0; i < 3; i++) {
      const l = await createLadder({ venueId, name: `Quiet Ladder ${++n}`, sport: "badminton", teamSize: 1, level: null }, ownerId);
      if (!l.ok) throw new Error(l.error);
      expect(await joinLadder(me, l.value.id, { adult: true })).toMatchObject({ ok: true });
    }
    const many = await queries(() => myMatches(me.id));
    expect(many.value.map((m) => m.kind)).toEqual(["ladder"]);
    expect(many.queries).toBe(few.queries);
  });
});

describe("in the account's summary", () => {
  it("comes with the summary the page draws from, so the page asks nothing more for it", async () => {
    const me = await account("Summary Agenda");
    const b = await book(me, courts[0], 2, 20);
    const res = await summaryRoute(new NextRequest("http://localhost/api/my/summary", { headers: { cookie: me.cookie } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.agenda.map((i: { key: string }) => i.key)).toEqual([`booking-${b.id}`]);
    expect(body.agenda[0]).toMatchObject({ venueName: "Agenda Hall", court: "Court 1", clashes: [] });
    // Nothing on it that a booking's lookup needs: no code, no phone.
    expect(JSON.stringify(body.agenda)).not.toContain(b.code);
    expect(JSON.stringify(body.agenda)).not.toContain(me.phone);
  });
});
