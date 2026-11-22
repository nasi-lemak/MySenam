import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { attendanceCsv, attendanceReport, markAttendance, registerFor, staffViewer, type Viewer } from "../src/lib/attendance";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { createAdmin } from "../src/lib/admin-auth";
import { setCoachLink } from "../src/lib/coach-schedule";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { contactShownAt, emergencyContactFor, readContact, removeEmergencyContact, setEmergencyContact } from "../src/lib/emergency-contacts";
import { addManaged, endManaging } from "../src/lib/managed-people";
import { eraseParticipant, participantHistory, placeParticipants } from "../src/lib/participants";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { addDays, todayISO } from "../src/lib/time";
import { createClassSessions, createCourt, createVenue, enrolPeople } from "../src/lib/store";
import * as contactRoute from "../src/app/api/my/people/emergency-contact/route";
import * as coachRegisterRoute from "../src/app/api/coach/[token]/register/route";
import { POST as bookRoute } from "../src/app/api/bookings/route";

/**
 * One emergency contact for a child a guardian manages (lib/emergency-contacts.ts; docs/features/programmes.md#an-emergency-contact-for-a-child):
 * set, changed and removed only by a guardian of that child, checked (a number, a name, a relationship and nothing else); shown on the
 * register of a session the child is booked into, to the venue's staff and the session's coach, on the session's day until it ends,
 * never before, after, to another coach, or in the report and spreadsheet; deleted with the child's record and with the erased
 * account that gave it; in the guardian's data export.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
/** A moment at the venue: `hh:mm` on `date`. */
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+08:00`);
let n = 0;
let venueId: number;
let ana: { id: number; name: string };
let ben: { id: number; name: string };
let manager: Viewer;
let desk: Viewer;

const phone = () => `0167${String(++n).padStart(6, "0")}`;
async function account(name = "Parent") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `emc${n}@emc.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
async function child(parent: { id: number; name: string }, displayName = `Aina ${++n}`) {
  const kid = await addManaged(parent.id, { displayName, relationship: "parent", authority: true }, parent.name);
  if (!kid.ok) throw new Error(kid.error);
  return kid.person;
}
const AUNT = { name: "Siti Rahman", phone: "012-345 6789", relationship: "Aunt" };
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const reg = async (viewer: Viewer, ref: { kind: "class" | "lesson"; id: number }, now: Date) => {
  const r = await registerFor(viewer, ref, now);
  if (!("lines" in r)) throw new Error(`refused: ${r.error}`);
  return r;
};

/** A class session `k` days ahead, 17:00 to 18:00, taught by `coach`, with `kid` enrolled by their guardian. */
async function classWith(k: number, coach: { id: number }, parent: { id: number; name: string; phone: string }, kid: { id: number; displayName: string }) {
  const room = await createCourt({ venueId, name: `Studio ${++n}`, sport: "tennis", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Junior tennis ${++n}`, instructor: "", coachId: coach.id, date: day(k), start: H(17), end: H(18), capacity: 8, price: 15, weeks: 1 });
  if (!made.ok) throw new Error(made.error);
  const cls = made.classes[0];
  const enrolled = await enrolPeople({ classId: cls.id, name: parent.name, phone: parent.phone, userId: parent.id, people: [{ id: kid.id, name: kid.displayName }] });
  if (!enrolled.ok) throw new Error("enrol");
  return cls;
}

beforeAll(async () => {
  const made = await createVenue({ name: "Contact Club", area: "Bangsar", address: "1 Jalan Hubung", phone: "0322223333" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const c = await createCourt({ venueId, name: "Court 1", sport: "tennis", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error("court");
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: H(8), until: H(21) }));
  for (const [name, set] of [["Ana Lim", (k: typeof ana) => (ana = k)], ["Ben Tan", (k: typeof ben) => (ben = k)]] as const) {
    const s = await saveCoach(venueId, { name, sports: ["tennis"], rate: 80, hours });
    if (!s.ok) throw new Error(s.error);
    set({ id: s.coach.id, name: s.coach.name });
  }
  for (const [role, set] of [["manager", (v: Viewer) => (manager = v)], ["desk", (v: Viewer) => (desk = v)]] as const) {
    const a = await createAdmin({ name: `Staff ${role}`, email: `${role}${++n}@emc.test`, password: "a long enough password", venueId, role });
    if (!a.ok) throw new Error(a.error);
    set(staffViewer({ id: a.admin.id, name: a.admin.name, role }));
  }
});

describe("what a guardian gives", () => {
  it("is set, changed and removed by a guardian of that child, removing it deletes the row, and the history keeps no details", async () => {
    const mum = await account("Mum");
    const kid = await child(mum);
    expect(await emergencyContactFor(mum.id, kid.id)).toEqual({ ok: true, contact: null });
    const set = await setEmergencyContact(mum, kid.id, AUNT);
    expect(set).toMatchObject({ ok: true, contact: AUNT });
    const changed = await setEmergencyContact(mum, kid.id, { name: "Ali Rahman", phone: "+60 13-222 3333", relationship: "Father" });
    expect(changed).toMatchObject({ ok: true, contact: { name: "Ali Rahman", phone: "+60 13-222 3333", relationship: "Father" } });
    const rows = (await getDb().prepare("SELECT contact_name FROM participant_emergency_contacts WHERE participant_id = ?").all(kid.id)) as unknown[];
    expect(rows).toHaveLength(1);
    expect(await removeEmergencyContact(mum, kid.id)).toEqual({ ok: true, removed: true });
    expect(await getDb().prepare("SELECT 1 FROM participant_emergency_contacts WHERE participant_id = ?").get(kid.id)).toBeFalsy();
    expect(await emergencyContactFor(mum.id, kid.id)).toEqual({ ok: true, contact: null });
    expect(await removeEmergencyContact(mum, kid.id)).toEqual({ ok: true, removed: false });
    const history = await participantHistory(kid.id);
    expect(history.map((e) => e.action)).toEqual(expect.arrayContaining(["emergency_contact.given", "emergency_contact.changed", "emergency_contact.removed"]));
    expect(JSON.stringify(history)).not.toMatch(/Siti|Rahman|345 6789/);
  });

  it("is nobody else's to read or change: another account, a guardian who ended the relationship, or a participant that is not theirs", async () => {
    const mum = await account("Mum");
    const kid = await child(mum);
    const stranger = await account("Stranger");
    expect(await setEmergencyContact(stranger, kid.id, AUNT)).toMatchObject({ ok: false, code: "EMC_NOT_GUARDIAN", status: 404 });
    expect(await emergencyContactFor(stranger.id, kid.id)).toMatchObject({ ok: false, code: "EMC_NOT_GUARDIAN" });
    await setEmergencyContact(mum, kid.id, AUNT);
    expect(await removeEmergencyContact(stranger, kid.id)).toMatchObject({ ok: false, code: "EMC_NOT_GUARDIAN" });
    expect(await setEmergencyContact(mum, 99999999, AUNT)).toMatchObject({ ok: false, code: "EMC_NOT_GUARDIAN" });
    // A second guardian of the same child may change it; once a guardian ends their relationship they may not.
    const dad = await account("Dad");
    await getDb()
      .prepare("INSERT INTO participant_guardians (participant_id, user_id, relationship, authority_declared_at, provenance) VALUES (?, ?, 'parent', now(), 'online')")
      .run(kid.id, dad.id);
    expect(await setEmergencyContact(dad, kid.id, { ...AUNT, relationship: "Aunt (mother's side)" })).toMatchObject({ ok: true });
    expect((await endManaging(dad.id, kid.id, null, dad.name)).ok).toBe(true);
    expect(await setEmergencyContact(dad, kid.id, AUNT)).toMatchObject({ ok: false, code: "EMC_NOT_GUARDIAN" });
    expect(await emergencyContactFor(mum.id, kid.id)).toMatchObject({ contact: { relationship: "Aunt (mother's side)" } });
  });

  it("checks the number, the name and the relationship, and refuses anything else, a medical note above all", async () => {
    for (const phone of ["", "12345", "call my aunt", "012-345 6789 ext 2", "+60 12 3456 7890 1234 5", "0123456789@x"])
      expect(readContact({ ...AUNT, phone }), phone).toMatchObject({ ok: false, code: "EMC_PHONE" });
    for (const phone of ["0123456789", "012-345 6789", "+60 12-345 6789", "(03) 2222 3333", "+65 9123 4567"]) expect(readContact({ ...AUNT, phone }), phone).toMatchObject({ phone });
    expect(readContact({ ...AUNT, name: "" })).toMatchObject({ code: "EMC_NAME" });
    expect(readContact({ ...AUNT, name: "x".repeat(61) })).toMatchObject({ code: "EMC_NAME" });
    expect(readContact({ ...AUNT, name: "siti@example.com" })).toMatchObject({ code: "EMC_NAME" });
    expect(readContact({ ...AUNT, relationship: "" })).toMatchObject({ code: "EMC_RELATIONSHIP" });
    expect(readContact({ ...AUNT, relationship: "x".repeat(31) })).toMatchObject({ code: "EMC_RELATIONSHIP" });
    expect(readContact({ ...AUNT, notes: "asthma, inhaler in bag" })).toMatchObject({ code: "EMC_EXTRA_FIELD" });
    expect(readContact({ ...AUNT, medical: "allergic to nuts" })).toMatchObject({ code: "EMC_EXTRA_FIELD" });
    expect(readContact({ name: "  Siti   Rahman ", phone: " 012-345 6789 ", relationship: " Aunt " })).toEqual(AUNT);
    const mum = await account("Mum");
    const kid = await child(mum);
    expect(await setEmergencyContact(mum, kid.id, { ...AUNT, phone: "nope" })).toMatchObject({ ok: false, code: "EMC_PHONE", status: 400 });
    expect(await setEmergencyContact(mum, kid.id, { ...AUNT, allergies: "nuts" })).toMatchObject({ ok: false, code: "EMC_EXTRA_FIELD" });
    expect(await getDb().prepare("SELECT 1 FROM participant_emergency_contacts WHERE participant_id = ?").get(kid.id)).toBeFalsy();
  });

  it("goes through the guardian's own route, signed in, and nobody else's", async () => {
    const mum = await account("Mum");
    const kid = await child(mum);
    const other = await account("Other");
    const post = (cookie: string | null, body: unknown) => contactRoute.POST(req("http://localhost/api/my/people/emergency-contact", "POST", cookie, body));
    const get = (cookie: string | null, id: number) => contactRoute.GET(req(`http://localhost/api/my/people/emergency-contact?id=${id}`, "GET", cookie));
    expect((await post(null, { action: "set", id: kid.id, ...AUNT })).status).toBe(401);
    expect((await post(other.cookie, { action: "set", id: kid.id, ...AUNT })).status).toBe(404);
    const bad = await post(mum.cookie, { action: "set", id: kid.id, ...AUNT, phone: "x" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("EMC_PHONE");
    const ok = await post(mum.cookie, { action: "set", id: kid.id, ...AUNT });
    expect(ok.status).toBe(200);
    expect((await ok.json()).contact).toMatchObject(AUNT);
    expect((await (await get(mum.cookie, kid.id)).json()).contact).toMatchObject(AUNT);
    expect((await get(other.cookie, kid.id)).status).toBe(404);
    expect((await post(mum.cookie, { action: "remove", id: kid.id })).status).toBe(200);
    expect((await (await get(mum.cookie, kid.id)).json()).contact).toBeNull();
    expect((await post(mum.cookie, { action: "other", id: kid.id })).status).toBe(400);
  });
});

describe("who sees it, and when", () => {
  it("is on a booked child's line of the register to the desk, a manager and the session's coach, on the day until the session ends", async () => {
    const mum = await account("Mum");
    const kid = await child(mum, "Aina Shown");
    await setEmergencyContact(mum, kid.id, AUNT);
    const cls = await classWith(2, ana, mum, kid);
    const ref = { kind: "class" as const, id: cls.id };
    const lineOf = async (viewer: Viewer, now: Date) => (await reg(viewer, ref, now)).lines.find((l) => l.name === "Aina Shown")!;
    const coach: Viewer = { kind: "coach", coachId: ana.id, name: ana.name };
    for (const viewer of [desk, manager, coach]) {
      // The day before (a manager may already mark early): not yet.
      expect((await lineOf(viewer, at(day(1), "17:30"))).emergencyContact).toBeNull();
      // On the day, before and during the session.
      expect((await lineOf(viewer, at(cls.date, "08:00"))).emergencyContact).toEqual(AUNT);
      expect((await lineOf(viewer, at(cls.date, "17:59"))).emergencyContact).toEqual(AUNT);
      // Once it has ended, and the days after, while the register is still open: no longer.
      expect((await lineOf(viewer, at(cls.date, "18:00"))).emergencyContact).toBeNull();
      expect((await lineOf(viewer, at(day(3), "12:00"))).emergencyContact).toBeNull();
    }
    // Another coach is not shown the register at all.
    const notTheirs = await registerFor({ kind: "coach", coachId: ben.id, name: ben.name }, ref, at(cls.date, "17:30"));
    expect("lines" in notTheirs).toBe(false);
    // The customer's own place carries none; nor do the manager's report and spreadsheet.
    const r = await reg(desk, ref, at(cls.date, "17:30"));
    expect(r.lines.filter((l) => l.emergencyContact).map((l) => l.name)).toEqual(["Aina Shown"]);
    const report = await attendanceReport(venueId, { classId: cls.id });
    const csv = await attendanceCsv(venueId, { classId: cls.id });
    expect(JSON.stringify(report)).not.toMatch(/Siti|345 6789/);
    expect(csv ?? "").not.toMatch(/Siti|345 6789/);
  });

  it("is at the coach's own link on the day, and not to another coach's link", async () => {
    const mum = await account("Mum");
    const kid = await child(mum, "Aina Link");
    await setEmergencyContact(mum, kid.id, AUNT);
    const cls = await classWith(1, ana, mum, kid);
    const tokenOf = async (coachId: number) => (await setCoachLink(coachId, venueId, true))!.link!.pageUrl.split("/coach/")[1];
    const anaToken = await tokenOf(ana.id);
    const benToken = await tokenOf(ben.id);
    const get = (token: string) =>
      coachRegisterRoute.GET(req(`http://localhost/api/coach/${token}/register?kind=class&id=${cls.id}`, "GET", null), { params: Promise.resolve({ token }) });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(at(day(0), "12:00"));
      const before = await (await get(anaToken)).json();
      expect(before.register.lines.find((l: { name: string }) => l.name === "Aina Link").emergencyContact).toBeNull();
      vi.setSystemTime(at(cls.date, "16:45"));
      const onDay = await (await get(anaToken)).json();
      expect(onDay.register.lines.find((l: { name: string }) => l.name === "Aina Link").emergencyContact).toEqual(AUNT);
      expect((await get(benToken)).status).toBe(404);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is on a coached lesson the child is booked into, and not on a place since cancelled or a session cancelled", async () => {
    const mum = await account("Mum");
    const kid = await child(mum, "Aina Lesson");
    await setEmergencyContact(mum, kid.id, AUNT);
    const res = await bookRoute(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `10.66.${++n % 250}.${n % 200}` },
        body: JSON.stringify({ venueId, sport: "tennis", date: day(2), start: H(10), end: H(11), name: mum.name, phone: mum.phone, coachId: ana.id }),
      })
    );
    const body = await res.json();
    if (res.status !== 201) throw new Error(JSON.stringify(body));
    const bookingId = body.booking.id as number;
    await placeParticipants(bookingId, { participants: [{ id: kid.id, name: kid.displayName }], customerName: mum.name, addedBy: { userId: mum.id } });
    const ref = { kind: "lesson" as const, id: bookingId };
    const coach: Viewer = { kind: "coach", coachId: ana.id, name: ana.name };
    const line = async (viewer: Viewer) => (await reg(viewer, ref, at(day(2), "10:30"))).lines.find((l) => l.name === "Aina Lesson");
    expect((await line(coach))?.emergencyContact).toEqual(AUNT);
    expect("lines" in (await registerFor({ kind: "coach", coachId: ben.id, name: ben.name }, ref, at(day(2), "10:30")))).toBe(false);
    // Marked, then cancelled: the line stays on the register, without the contact.
    const key = (await line(desk))!.key;
    expect((await markAttendance(desk, ref, { key, mark: "present" }, at(day(2), "10:30"))).ok).toBe(true);
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(bookingId);
    const after = await line(desk);
    expect(after).toMatchObject({ cancelled: true, emergencyContact: null });
  });

  it("decides the window on the venue's clock", () => {
    const s = { date: "2026-12-01", endMin: H(18), zone: ZONE, cancelled: false };
    expect(contactShownAt(s, at("2026-11-30", "23:59"))).toBe(false);
    expect(contactShownAt(s, at("2026-12-01", "00:00"))).toBe(true);
    expect(contactShownAt(s, at("2026-12-01", "17:59"))).toBe(true);
    expect(contactShownAt(s, at("2026-12-01", "18:00"))).toBe(false);
    expect(contactShownAt({ ...s, cancelled: true }, at("2026-12-01", "12:00"))).toBe(false);
  });
});

describe("export and erasure", () => {
  it("is in the guardian's data export with the child's record", async () => {
    const mum = await account("Mum");
    const kid = await child(mum, "Aina Export");
    await setEmergencyContact(mum, kid.id, AUNT);
    const data = (await exportCustomerData(mum.id)) as unknown as { managedPeople: { name: string; emergencyContact: unknown }[] };
    expect(data.managedPeople.find((p) => p.name === "Aina Export")?.emergencyContact).toMatchObject({ name: AUNT.name, phone: AUNT.phone, relationship: "Aunt" });
  });

  it("is deleted with the child's record, and when the account that gave it is erased", async () => {
    const mum = await account("Mum");
    const kid = await child(mum);
    await setEmergencyContact(mum, kid.id, AUNT);
    await eraseParticipant(kid.id, "Test");
    expect(await getDb().prepare("SELECT 1 FROM participant_emergency_contacts WHERE participant_id = ?").get(kid.id)).toBeFalsy();

    // The child stays with a second guardian; the contact the erased guardian gave goes with them.
    const mum2 = await account("Mum");
    const kid2 = await child(mum2);
    const dad = await account("Dad");
    await getDb()
      .prepare("INSERT INTO participant_guardians (participant_id, user_id, relationship, authority_declared_at, provenance) VALUES (?, ?, 'parent', now(), 'online')")
      .run(kid2.id, dad.id);
    await setEmergencyContact(mum2, kid2.id, AUNT);
    await eraseCustomer(mum2.id);
    expect(await getDb().prepare("SELECT 1 FROM participants WHERE id = ?").get(kid2.id)).toBeTruthy();
    expect(await getDb().prepare("SELECT 1 FROM participant_emergency_contacts WHERE participant_id = ?").get(kid2.id)).toBeFalsy();

    // One the other guardian gave stays when somebody else is erased.
    await setEmergencyContact(dad, kid2.id, AUNT);
    const stranger = await account("Stranger");
    await eraseCustomer(stranger.id);
    expect(await getDb().prepare("SELECT 1 FROM participant_emergency_contacts WHERE participant_id = ?").get(kid2.id)).toBeTruthy();
  });
});
