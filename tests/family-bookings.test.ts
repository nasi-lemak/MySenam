import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { pastNewestFirst, upcomingSoonestFirst } from "../src/lib/booking-order";
import { getDb } from "../src/lib/db";
import { familySessions, reminderCopiesFor, setReminderCopy } from "../src/lib/family-bookings";
import { addManaged, editManaged, listManaged } from "../src/lib/managed-people";
import { notifyReminders } from "../src/lib/notify";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { addDays, todayISO } from "../src/lib/time";
import { createClassSessions, createCourt, createVenue, enrolPeople, listUserBookings } from "../src/lib/store";
import * as familyRoute from "../src/app/api/my/family/route";

/**
 * A family's sessions (lib/family-bookings.ts; docs/features/booking.md#a-familys-sessions): a guardian sees each child's upcoming
 * sessions whoever booked them, by live relationships only, naming only their own children; a co-guardian's copy of the day-before
 * reminder is opt-in and names only what they may see; a class booking names its class on the account and in the reminder; the
 * account lists what is to come soonest first.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
let n = 0;
let venueId: number;

const phone = () => `0167${String(++n).padStart(6, "0")}`;
async function account(name: string, confirmed = true) {
  const made = await registerUser({ name: `${name} ${++n}`, email: `fam${n}@fam.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (confirmed) await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.66.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

async function aClass(k: number, name = `Junior swim ${++n}`) {
  const room = await createCourt({ venueId, name: `Pool ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name, instructor: "Coach Lim", date: day(k), start: H(17), end: H(18), capacity: 8, price: 15, weeks: 1 });
  if (!made.ok) throw new Error(made.error);
  return { ...made.classes[0], room: room.court.name };
}
async function coGuardian(of: { id: number; name: string }, childId: number, who: { id: number; name: string }) {
  const { code } = (await createInvite(of, childId, "guardian")) as { code: string };
  const accepted = await acceptInvite(who, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
}
async function child(of: { id: number; name: string }, name: string) {
  const made = await addManaged(of.id, { displayName: name, relationship: "parent", authority: true }, of.name);
  if (!made.ok) throw new Error(made.error);
  return made.person;
}

beforeAll(async () => {
  const made = await createVenue({ name: "Family Club", area: "Bangsar", address: "1 Jalan Keluarga", phone: "0322220000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  // Live, so it sends its reminders.
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
});

describe("who sees a child's sessions", () => {
  it("each live guardian sees them whoever booked them, naming only their own children; nobody else, and not after the relationship ends", async () => {
    const mum = await account("Mum");
    const dad = await account("Dad");
    const step = await account("Stepdad");
    const aisha = await child(mum, "Aisha Rahman");
    const omar = await child(mum, "Omar Rahman");
    await coGuardian(mum, aisha.id, dad);
    await coGuardian(mum, aisha.id, step);
    const cls = await aClass(3, "Junior swim A");
    const later = await aClass(6, "Junior swim B");
    // The mother books both children into the later class, and Aisha into the earlier one.
    const both = await enrolPeople({ classId: later.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: aisha.id, name: aisha.displayName }, { id: omar.id, name: omar.displayName }] });
    const one = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: aisha.id, name: aisha.displayName }] });
    if (!both.ok || !one.ok) throw new Error("enrol");

    const forMum = await familySessions(mum.id);
    expect(forMum.map((s) => [s.classTitle, s.names, s.bookedByYou])).toEqual([
      ["Junior swim A", ["Aisha Rahman"], true],
      ["Junior swim B", ["Aisha Rahman"], true],
      ["Junior swim B", ["Omar Rahman"], true],
    ]);
    // The father is Aisha's guardian only: her sessions, booked by someone else, and never Omar's.
    const forDad = await familySessions(dad.id);
    expect(forDad.map((s) => [s.classTitle, s.names, s.bookedByYou])).toEqual([
      ["Junior swim A", ["Aisha Rahman"], false],
      ["Junior swim B", ["Aisha Rahman"], false],
    ]);
    expect(forDad[0]).toMatchObject({ venueName: "Family Club", where: cls.room, startMin: H(17) });
    // Nothing that identifies the booking or its money (a lesson's coach, by the name venues show, says what it is: B144).
    expect(Object.keys(forDad[0]).sort()).toEqual(["bookedByYou", "bookingId", "classTitle", "coachName", "date", "endMin", "names", "participantIds", "sport", "startMin", "venueName", "where", "zone"]);
    expect(forDad[0].coachName).toBeNull();
    // A stranger sees nothing; a revoked relationship sees nothing; one this guardian archived sees nothing.
    expect(await familySessions((await account("Stranger")).id)).toEqual([]);
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(aisha.id, step.id)) as { id: number };
    expect(await familySessions(step.id)).toHaveLength(2);
    expect(await revokeGuardianship(g.id, { userId: step.id, name: step.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await familySessions(step.id)).toEqual([]);
    expect(await editManaged(dad.id, aisha.id, { archived: true }, dad.name)).toMatchObject({ ok: true });
    expect(await familySessions(dad.id)).toEqual([]);
  });

  it("the route answers for the signed-in account only", async () => {
    expect((await familyRoute.GET(req("http://localhost/api/my/family", "GET", null))).status).toBe(401);
    const lone = await account("Lone");
    const res = await familyRoute.GET(req("http://localhost/api/my/family", "GET", lone.cookie));
    expect(await res.json()).toEqual({ sessions: [], copies: [] });
  });
});

describe("a co-guardian's copy of the day-before reminder", () => {
  it("is off by default, set on the child's row by their own guardian only, and names only what they may see", async () => {
    const mum = await account("Mum");
    const dad = await account("Dad");
    const gran = await account("Gran");
    const unconfirmed = await account("New", false);
    const aisha = await child(mum, "Aisha Rahman");
    const omar = await child(mum, "Omar Rahman");
    await coGuardian(mum, aisha.id, dad);
    await coGuardian(mum, aisha.id, gran);
    await coGuardian(mum, aisha.id, unconfirmed);
    // Off by default, on each guardian's row.
    expect((await listManaged(dad.id)).find((p) => p.id === aisha.id)).toMatchObject({ reminderCopy: false });
    // Only for a child of their own: Omar is not the father's.
    expect(await setReminderCopy(dad.id, omar.id, true)).toBe(false);
    const on = await familyRoute.POST(req("http://localhost/api/my/family", "POST", dad.cookie, { participantId: aisha.id, reminderCopy: true }));
    expect(await on.json()).toEqual({ copies: [aisha.id] });
    expect((await familyRoute.POST(req("http://localhost/api/my/family", "POST", dad.cookie, { participantId: omar.id, reminderCopy: true }))).status).toBe(404);
    expect((await listManaged(dad.id)).find((p) => p.id === aisha.id)).toMatchObject({ reminderCopy: true });
    expect(await setReminderCopy(mum.id, aisha.id, true)).toBe(true);
    expect(await setReminderCopy(unconfirmed.id, aisha.id, true)).toBe(true);

    const cls = await aClass(3, "Junior swim C");
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, email: mum.email, userId: mum.id, people: [{ id: aisha.id, name: aisha.displayName }, { id: omar.id, name: omar.displayName }] });
    if (!made.ok) throw new Error(made.error);
    const [forAisha, forOmar] = made.bookings;
    // The father only: not the mother who booked it, not a guardian who did not ask, not an address never proved.
    expect((await reminderCopiesFor(forAisha.id)).map((c) => [c.userId, c.names])).toEqual([[dad.id, ["Aisha Rahman"]]]);
    expect(await reminderCopiesFor(forOmar.id)).toEqual([]);

    const start = new Date(`${cls.date}T17:00:00+08:00`).getTime();
    await notifyReminders(new Date(start - 10 * 3_600_000));
    const db = getDb();
    const sent = (await db.prepare("SELECT recipient, channel, subject, body, dedupe_key FROM messages WHERE booking_id = ? AND kind = 'booking_reminder' ORDER BY id").all(forAisha.id)) as {
      recipient: string;
      channel: string;
      subject: string;
      body: string;
      dedupe_key: string;
    }[];
    const toMum = sent.filter((m) => m.recipient === mum.email);
    const toDad = sent.filter((m) => m.recipient === dad.email);
    expect(toMum).toHaveLength(1);
    expect(toDad).toHaveLength(1);
    expect(sent.some((m) => m.recipient === gran.email || m.recipient === unconfirmed.email)).toBe(false);
    // The booker's reminder names the class and its room, and the child.
    expect(toMum[0].body).toContain(`Junior swim C (${cls.room})`);
    expect(toMum[0].body).toContain("Aisha Rahman");
    // The copy: email only, the child, the class, where and when; never the code or a link to change it, never Omar or the booker.
    expect(toDad[0]).toMatchObject({ channel: "email", dedupe_key: `reminder:${forAisha.code}:${cls.date}:${H(17)}:guardian:${dad.id}` });
    expect(toDad[0].body).toContain("Aisha Rahman");
    expect(toDad[0].body).toContain(`Junior swim C (${cls.room})`);
    for (const secret of [forAisha.code, "Omar", mum.name, "/my-booking"]) expect(toDad[0].body + toDad[0].subject).not.toContain(secret);
    // Run again: nothing new.
    await notifyReminders(new Date(start - 9 * 3_600_000));
    expect(((await db.prepare("SELECT COUNT(*)::int AS n FROM messages WHERE booking_id = ? AND kind = 'booking_reminder'").get(forAisha.id)) as { n: number }).n).toBe(sent.length);
  });
});

describe("the account's own list", () => {
  it("names a class booking's class beside its room", async () => {
    const mum = await account("Lister");
    const cls = await aClass(4, "Junior swim D");
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [null] });
    if (!made.ok) throw new Error(made.error);
    expect((await listUserBookings(mum.id)).find((b) => b.id === made.bookings[0].id)).toMatchObject({ classTitle: "Junior swim D", courtName: cls.room });
  });

  it("lists what is to come soonest first, and what is past newest first", () => {
    const at = (id: number, date: string, startHour: number) => ({ id, date, startHour });
    const list = [at(1, "2026-12-03", 9), at(2, "2026-12-01", 18), at(3, "2026-12-01", 8), at(4, "2026-12-05", 7)];
    expect(upcomingSoonestFirst(list).map((b) => b.id)).toEqual([3, 2, 1, 4]);
    expect(pastNewestFirst(list).map((b) => b.id)).toEqual([4, 1, 2, 3]);
    // The list it was given is left as it was (other screens read the server's order).
    expect(list.map((b) => b.id)).toEqual([1, 2, 3, 4]);
  });
});
