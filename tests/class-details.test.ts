import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { changeClass } from "../src/lib/class-changes";
import { ageVerdict, ageVerdicts, notifyNextTermPriority, readClassDetails } from "../src/lib/class-entry";
import { termsToRepeat } from "../src/lib/class-terms-to-repeat";
import { getDb } from "../src/lib/db";
import { exportCustomerData } from "../src/lib/privacy";
import { addManaged } from "../src/lib/managed-people";
import { createClassSessions, createCourt, createVenue, enrolInClass, enrolInTerm, enrolPeople, getClass, joinClassWaitlist } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as adminClasses from "../src/app/api/admin/classes/route";
import * as publicClasses from "../src/app/api/classes/route";
import * as enrolRoute from "../src/app/api/classes/enrol/route";
import * as adminWaitlist from "../src/app/api/admin/waitlist/route";
import { joinAtVenue } from "../src/lib/waitlist-venue";

/**
 * What a class says about itself, the ages it takes as declared, and current students first for its next term
 * (lib/class-entry.ts; docs/features/programmes.md#what-a-class-says-about-itself; the team's decisions of 23 November 2026).
 */

let venueId: number;
let courtId: number;
let managerCookie: string;
let deskCookie: string;
let n = 0;
const phone = () => `0123${String(++n).padStart(6, "0")}`;
const ip = () => `10.88.${++n % 250}.${n % 200}`;
const soon = addDays(todayISO(), 3);
/** Born so as to be `age` on `day` exactly (a birthday that day), or one day later (`age - 1` that day). */
const bornFor = (age: number, day: string, dayLate = false) => {
  const d = `${Number(day.slice(0, 4)) - age}${day.slice(4)}`;
  return dayLate ? addDays(d, 1) : d;
};

beforeAll(async () => {
  const v = await createVenue({ name: "Ages Academy", area: "Subang", address: "1 Jalan Umur", phone: "0378880000" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
  const c = await createCourt({ venueId, name: "Studio A", sport: "gym", offPeakRate: 10, peakRate: 10, capacity: 12 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  const manager = await createAdmin({ name: "Mira Manager", email: "mira-cdt@venue.my", password: "manager-pass-1", venueId });
  const desk = await createAdmin({ name: "Dina Desk", email: "dina-cdt@venue.my", password: "desk-password-1", venueId, role: "desk" });
  if (!manager.ok || !desk.ok) throw new Error("staff");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
});

/** A room of its own for each class, so no two clash. */
async function room(): Promise<number> {
  const c = await createCourt({ venueId, name: `Studio ${++n}`, sport: "gym", offPeakRate: 10, peakRate: 10, capacity: 12 });
  if (!c.ok) throw new Error(c.error);
  return c.court.id;
}

async function aClass(opts: { date?: string; weeks?: number; capacity?: number; ageMin?: number | null; ageMax?: number | null; level?: "all" | "beginner" | "advanced" | null } = {}) {
  const made = await createClassSessions({
    courtId: await room(),
    name: `Junior gym ${++n}`,
    instructor: "Coach Lim",
    date: opts.date ?? soon,
    startHour: 10,
    endHour: 11,
    capacity: opts.capacity ?? 6,
    price: 20,
    weeks: opts.weeks ?? 1,
    details: { level: opts.level ?? null, ageMin: opts.ageMin ?? null, ageMax: opts.ageMax ?? null, description: null, equipment: null, equipmentNote: null },
  });
  if (!made.ok) throw new Error(made.error);
  return made.classes;
}

async function parentWithChild(childName = "Aisyah") {
  const ph = phone();
  const made = await registerUser({ name: `Parent ${++n}`, email: `parent${n}@cdt.test`, phone: ph, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  const kid = await addManaged(made.user.id, { displayName: childName, relationship: "parent", authority: true }, made.user.name);
  if (!kid.ok) throw new Error(kid.error);
  return { user: made.user, phone: ph, child: { id: kid.person.id, name: kid.person.displayName } };
}

const post = (url: string, body: unknown, cookie?: string) =>
  new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip(), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

describe("what a class says about itself", () => {
  it("reads a level, ages, a description and equipment, refusing contact details and nonsense", () => {
    expect(readClassDetails({ level: "beginner", ageMin: "8", ageMax: 12, description: " Footwork and fun. ", equipment: "some", equipmentNote: "Rackets lent" })).toEqual({
      ok: true,
      details: { level: "beginner", ageMin: 8, ageMax: 12, description: "Footwork and fun.", equipment: "some", equipmentNote: "Rackets lent" },
    });
    expect(readClassDetails({})).toMatchObject({ ok: true, details: { level: null, ageMin: null, ageMax: null, description: null, equipment: null } });
    // A note without equipment says nothing.
    expect(readClassDetails({ equipmentNote: "x" })).toMatchObject({ ok: true, details: { equipmentNote: null } });
    expect(readClassDetails({ level: "expert" })).toMatchObject({ ok: false, code: "CLASS_DETAILS_BAD" });
    expect(readClassDetails({ ageMin: 12, ageMax: 8 })).toMatchObject({ ok: false, code: "CLASS_AGES_BAD" });
    expect(readClassDetails({ ageMin: 8.5 })).toMatchObject({ ok: false, code: "CLASS_AGES_BAD" });
    expect(readClassDetails({ description: "x".repeat(501) })).toMatchObject({ ok: false, code: "CLASS_DESCRIPTION_LONG" });
    expect(readClassDetails({ description: "Call Coach Lim on 012-345 6789" })).toMatchObject({ ok: false, code: "CLASS_DETAILS_CONTACT" });
    expect(readClassDetails({ equipment: "bring", equipmentNote: "ask lim@coach.my" })).toMatchObject({ ok: false, code: "CLASS_DETAILS_CONTACT" });
  });

  it("is saved when scheduled, changed for the whole series, and carried to the next term", async () => {
    const res = await adminClasses.POST(
      post(
        "http://localhost/api/admin/classes",
        {
          courtId, name: "Kids' gymnastics", instructor: "Coach Tan", date: addDays(todayISO(), 2), start: 16 * 60, end: 17 * 60, capacity: 8, price: 25, weeks: 2,
          details: { level: "beginner", ageMin: 6, ageMax: 9, description: "Rolls and balance.", equipment: "provided" },
        },
        managerCookie
      )
    );
    expect(res.status).toBe(201);
    const made = (await res.json()).classes as { id: number }[];
    expect(await getClass(made[1].id)).toMatchObject({ level: "beginner", ageMin: 6, ageMax: 9, description: "Rolls and balance.", equipment: "provided", equipmentNote: null });
    const changed = await changeClass(made[0].id, { details: { level: "all", ageMin: 6, ageMax: 10, description: "Rolls, balance and bars.", equipment: "bring", equipmentNote: "Wear socks" }, series: true });
    expect(changed).toMatchObject({ ok: true, told: 0 });
    for (const c of made)
      expect(await getClass(c.id)).toMatchObject({ level: "all", ageMax: 10, description: "Rolls, balance and bars.", equipment: "bring", equipmentNote: "Wear socks" });
    expect(await changeClass(made[0].id, { details: { description: "email me: tan@gym.my" } })).toMatchObject({ ok: false, code: "CLASS_DETAILS_CONTACT" });
    const term = (await termsToRepeat(venueId, todayISO())).find((x) => x.name === "Kids' gymnastics");
    expect(term?.next.details).toEqual({ level: "all", ageMin: 6, ageMax: 10, description: "Rolls, balance and bars.", equipment: "bring", equipmentNote: "Wear socks" });
  });

  it("filters the classes page by level (an all-levels class counts for each) and by an age a class suits", async () => {
    const day = addDays(todayISO(), 5);
    const [beginners] = await aClass({ date: day, level: "beginner", ageMin: 8, ageMax: 12 });
    const [everyone] = await aClass({ date: day, level: "all" });
    const [advanced] = await aClass({ date: day, level: "advanced", ageMin: 16 });
    const list = async (q: string) => (await (await publicClasses.GET(new NextRequest(`http://localhost/api/classes?date=${day}${q}`))).json()) as {
      classes: { id: number }[];
      levels: { level: string; count: number }[];
      ageRanged: boolean;
    };
    const ids = (r: { classes: { id: number }[] }) => r.classes.map((c) => c.id).filter((id) => [beginners.id, everyone.id, advanced.id].includes(id)).sort((a, b) => a - b);
    const all = await list("");
    expect(all.ageRanged).toBe(true);
    // Only levels a class says are offered; "all levels" counts for each.
    expect(all.levels.map((l) => l.level)).toEqual(["beginner", "advanced"]);
    expect(ids(await list("&level=beginner"))).toEqual([beginners.id, everyone.id]);
    expect(ids(await list("&level=advanced"))).toEqual([everyone.id, advanced.id]);
    expect(ids(await list("&age=10"))).toEqual([beginners.id, everyone.id]);
    expect(ids(await list("&age=17&level=advanced"))).toEqual([everyone.id, advanced.id]);
    expect((await publicClasses.GET(new NextRequest(`http://localhost/api/classes?age=200`))).status).toBe(400);
    // One class by its link, however far ahead.
    const [far] = await aClass({ date: addDays(todayISO(), 40) });
    expect(((await (await publicClasses.GET(new NextRequest(`http://localhost/api/classes?class=${far.id}`))).json()).classes as { id: number }[]).map((c) => c.id)).toEqual([far.id]);
  });
});

describe("a class's ages, by the age declared on the session's date", () => {
  it("works out the age with the tournaments' helper on the session's date, never today", () => {
    const session = { id: 1, date: "2027-03-10", ageMin: 8, ageMax: 12 };
    // Eight on the day itself.
    expect(ageVerdict(session, { id: 5, name: "Aisyah" }, { birthDates: { "5": "2019-03-10" } })).toEqual({ how: "birth_date", declaredAge: 8 });
    expect(ageVerdict(session, { id: 5, name: "Aisyah" }, { birthDates: { "5": "2019-03-11" } })).toMatchObject({ ok: false, code: "CLASS_AGE_OUTSIDE", vars: { name: "Aisyah", age: 7, ages: "8–12" } });
    expect(ageVerdict(session, { id: 5, name: "Aisyah" }, {})).toMatchObject({ ok: false, code: "CLASS_AGE_NEEDED" });
    expect(ageVerdict(session, null, {})).toMatchObject({ ok: false, code: "CLASS_AGE_CONFIRM" });
    expect(ageVerdict(session, null, { selfInRange: true })).toEqual({ how: "confirmed", declaredAge: null });
    expect(ageVerdict(session, null, { birthDates: { self: "1990-01-01" }, selfInRange: true })).toMatchObject({ ok: false, code: "CLASS_AGE_YOU_OUTSIDE" });
    // A child cannot be ticked in: their date of birth is asked.
    expect(ageVerdict(session, { id: 5, name: "Aisyah" }, { selfInRange: true })).toMatchObject({ ok: false, code: "CLASS_AGE_NEEDED" });
    expect(ageVerdict({ ...session, ageMin: null, ageMax: null }, null, undefined)).toBeNull();
  });

  it("enrols a child only within the ages, keeping the age worked out and how, never the date of birth", async () => {
    const [session] = await aClass({ ageMin: 8, ageMax: 12 });
    const fam = await parentWithChild();
    const base = { classId: session.id, name: fam.user.name, phone: fam.phone, userId: fam.user.id, people: [fam.child] };
    expect(await enrolPeople({ ...base, ages: { birthDates: { [fam.child.id]: bornFor(8, session.date, true) } } })).toMatchObject({ ok: false, code: "CLASS_AGE_OUTSIDE" });
    expect(await enrolPeople(base)).toMatchObject({ ok: false, code: "CLASS_AGE_NEEDED" });
    const made = await enrolPeople({ ...base, ages: { birthDates: { [fam.child.id]: bornFor(8, session.date) } } });
    expect(made.ok).toBe(true);
    const kept = (await getDb().prepare("SELECT * FROM class_age_checks WHERE booking_id = ?").get(made.ok ? made.bookings[0].id : 0)) as Record<string, unknown>;
    expect(kept).toMatchObject({ participant_id: fam.child.id, declared_age: 8, how: "birth_date", session_date: session.date });
    expect(Object.keys(kept)).not.toContain("birth_date");
    // In the parent's data export: the class, its date, the age and how, never a date of birth.
    const exported = await exportCustomerData(fam.user.id);
    expect(exported?.classAges).toEqual([{ className: session.name, date: session.date, declaredAge: 8, how: "birth_date", forParticipant: true }]);
  });

  it("asks an adult for their date of birth or their word, recorded as declared", async () => {
    const [session] = await aClass({ ageMin: 50 });
    const who = phone();
    expect(await enrolInClass({ classId: session.id, name: "Encik Ali", phone: who })).toMatchObject({ ok: false, code: "CLASS_AGE_CONFIRM" });
    const made = await enrolInClass({ classId: session.id, name: "Encik Ali", phone: who, ages: { selfInRange: true } });
    expect(made.ok).toBe(true);
    expect(await getDb().prepare("SELECT how, declared_age FROM class_age_checks WHERE booking_id = ?").get(made.ok ? made.booking.id : 0)).toEqual({ how: "confirmed", declared_age: null });
  });

  it("checks each session of a term on its own date", async () => {
    const sessions = await aClass({ ageMax: 7, weeks: 3 });
    const fam = await parentWithChild("Ben");
    // Eight on the second session's date: the first is taken, the later ones skipped and named.
    const term = await enrolInTerm({
      classId: sessions[0].id, name: fam.user.name, phone: fam.phone, userId: fam.user.id, people: [fam.child],
      ages: { birthDates: { [fam.child.id]: bornFor(8, sessions[1].date) } },
    });
    expect(term.ok && term.bookings.map((b) => b.date)).toEqual([sessions[0].date]);
    expect(term.ok && term.skipped.map((s) => s.date)).toEqual([sessions[1].date, sessions[2].date]);
  });

  it("lets staff at the counter enrol outside the ages with a reason, logged; a customer cannot", async () => {
    const [session] = await aClass({ ageMin: 10, ageMax: 14 });
    const body = { classId: session.id, name: "Walk In", phone: phone(), birthDates: { self: bornFor(9, session.date) } };
    const refused = await enrolRoute.POST(post("http://localhost/api/classes/enrol", body, deskCookie));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "CLASS_AGE_YOU_OUTSIDE", ageOverridable: true });
    const online = await enrolRoute.POST(post("http://localhost/api/classes/enrol", body));
    expect(await online.json()).not.toHaveProperty("ageOverridable");
    expect((await enrolRoute.POST(post("http://localhost/api/classes/enrol", { ...body, ageOverrideReason: "Coach said yes" }))).status).toBe(403);
    expect((await enrolRoute.POST(post("http://localhost/api/classes/enrol", { ...body, ageOverrideReason: "x" }, deskCookie))).status).toBe(400);
    const ok = await enrolRoute.POST(post("http://localhost/api/classes/enrol", { ...body, ageOverrideReason: "Sister in the class, coach agreed" }, deskCookie));
    expect(ok.status).toBe(201);
    const code = (await ok.json()).booking.code as string;
    const row = (await getDb()
      .prepare("SELECT a.how, a.declared_age, a.reason, a.by_admin_id FROM class_age_checks a JOIN bookings b ON b.id = a.booking_id WHERE b.code = ?")
      .get(code)) as Record<string, unknown>;
    expect(row).toMatchObject({ how: "staff_override", declared_age: 9, reason: "Sister in the class, coach agreed" });
    expect(row.by_admin_id).not.toBeNull();
    const logged = (await listActivity([venueId])).find((a) => a.action === "class.age_override" && a.bookingCode === code);
    expect(logged?.detail).toContain("Sister in the class, coach agreed");
    expect(logged?.adminName).toBe("Dina Desk");
  });

  it("asks the same on joining a waiting list, and a claimed offer uses what was declared then", async () => {
    const [session] = await aClass({ ageMin: 8, ageMax: 12, capacity: 1 });
    expect((await enrolInClass({ classId: session.id, name: "First", phone: phone(), ages: { selfInRange: true } })).ok).toBe(true);
    const fam = await parentWithChild("Chen");
    const people = { participants: [fam.child], customerTakesPart: false };
    const base = { classId: session.id, name: fam.user.name, phone: fam.phone, userId: fam.user.id, people };
    expect(await joinClassWaitlist(base)).toMatchObject({ ok: false, code: "CLASS_AGE_NEEDED" });
    const joined = await joinClassWaitlist({ ...base, ages: { birthDates: { [fam.child.id]: bornFor(10, session.date) } } });
    expect(joined.ok).toBe(true);
    const entryId = joined.ok ? joined.entry.id : 0;
    expect(await ageVerdicts(session, [fam.child], undefined, entryId)).toEqual({ ok: true, verdicts: [{ how: "birth_date", declaredAge: 10 }] });
  });
});

describe("the counter's waiting list for a class with ages", () => {
  it("takes the age the customer declares, as staff enter it, recorded as declared; the API key is refused", async () => {
    const [session] = await aClass({ ageMin: 8, ageMax: 12, capacity: 1 });
    expect((await enrolInClass({ classId: session.id, name: "First", phone: phone(), ages: { selfInRange: true } })).ok).toBe(true);
    const queue = (extra: Record<string, unknown>) =>
      adminWaitlist.POST(post("http://localhost/api/admin/waitlist", { venueId, classId: session.id, name: "Caller Chong", phone: phone(), ...extra }, deskCookie));
    const none = await queue({});
    expect(none.status).toBe(409);
    expect(await none.json()).toMatchObject({ code: "CLASS_AGE_CONFIRM" });
    expect(await (await queue({ declaredAge: 14 })).json()).toMatchObject({ code: "CLASS_AGE_YOU_OUTSIDE" });
    const ok = await queue({ declaredAge: 9 });
    expect(ok.status).toBe(201);
    const entryId = (await ok.json()).entry.id as number;
    expect(await getDb().prepare("SELECT how, declared_age, participant_id FROM class_age_checks WHERE waitlist_id = ?").get(entryId)).toEqual({
      how: "age",
      declared_age: 9,
      participant_id: null,
    });
    // A customer cannot give an age that way: it is staff's entry of what is declared.
    const { POST: customerQueue } = await import("../src/app/api/waitlist/route");
    expect((await customerQueue(post("http://localhost/api/waitlist", { classId: session.id, name: "Self Sara", phone: phone(), declaredAge: 9 }))).status).toBe(403);
    // The venue's API key carries no declared ages.
    const viaApi = await joinAtVenue(venueId, { channel: "api", apiKeyId: 1, name: "API key 1" }, { classId: session.id, name: "Api Ahmad", phone: phone(), declaredAge: 9 });
    expect(viaApi).toMatchObject({ ok: false, code: "CLASS_AGE_API", status: 409 });
  });
});

describe("current students first for the next term", () => {
  it("emails the last term's students once, refuses strangers in the window, and opens after it", async () => {
    const last = await aClass({ date: addDays(todayISO(), 1), weeks: 2 });
    const series = (await getClass(last[0].id))!.seriesCode!;
    const fam = await parentWithChild("Dara");
    const child = await enrolPeople({ classId: last[0].id, name: fam.user.name, phone: fam.phone, email: fam.user.email, userId: fam.user.id, people: [fam.child] });
    expect(child.ok).toBe(true);
    await getDb().prepare("UPDATE bookings SET locale = 'ms' WHERE id = ?").run(child.ok ? child.bookings[0].id : 0);
    const guestPhone = phone();
    expect((await enrolInClass({ classId: last[1].id, name: "Guest Gita", phone: guestPhone, email: "gita@cdt.test" })).ok).toBe(true);
    expect((await enrolInClass({ classId: last[0].id, name: "Guest Gita", phone: guestPhone, email: "GITA@cdt.test" })).ok).toBe(true);

    const body = {
      courtId: await room(), name: "Junior gym, next term", instructor: "Coach Lim", date: addDays(todayISO(), 20), start: 10 * 60, end: 11 * 60, capacity: 6, price: 20, weeks: 2,
      repeatOf: series,
    };
    expect((await adminClasses.POST(post("http://localhost/api/admin/classes", { ...body, priorityDays: 15 }, managerCookie))).status).toBe(400);
    expect((await adminClasses.POST(post("http://localhost/api/admin/classes", { ...body, repeatOf: "CL-NOTOURS" , priorityDays: 7 }, managerCookie))).status).toBe(400);
    const res = await adminClasses.POST(post("http://localhost/api/admin/classes", { ...body, priorityDays: 7 }, managerCookie));
    expect(res.status).toBe(201);
    const next = (await res.json()).classes as { id: number; priorityEndsOn: string }[];
    expect(next[0].priorityEndsOn).toBe(addDays(todayISO(), 6));

    const mail = async () =>
      (await getDb().prepare("SELECT recipient, locale, subject, body FROM messages WHERE kind = 'class_next_term' ORDER BY id").all()) as {
        recipient: string; locale: string; subject: string; body: string;
      }[];
    const sent = await mail();
    // One per address (the guest's two places, one email), in the language each booked in.
    expect(sent.map((m) => m.recipient.toLowerCase()).sort()).toEqual([fam.user.email.toLowerCase(), "gita@cdt.test"].sort());
    const toParent = sent.find((m) => m.recipient === fam.user.email)!;
    expect(toParent.locale).toBe("ms");
    expect(toParent.subject).toContain("Junior gym, next term");
    expect(toParent.body).toContain(`/classes?class=${next[0].id}`);
    // Told once: a second call writes nothing new.
    await notifyNextTermPriority(next[0].id);
    expect(await mail()).toHaveLength(2);

    // A stranger is refused in the window; the term's own students are not (the child by who they are, the guest by their number).
    const stranger = await enrolInClass({ classId: next[0].id, name: "New Nina", phone: phone() });
    expect(stranger).toMatchObject({ ok: false, code: "CLASS_PRIORITY", vars: { until: addDays(todayISO(), 6), opens: addDays(todayISO(), 7) } });
    const otherChild = await parentWithChild("Eli");
    expect(await enrolPeople({ classId: next[0].id, name: otherChild.user.name, phone: otherChild.phone, userId: otherChild.user.id, people: [otherChild.child] })).toMatchObject({
      ok: false,
      code: "CLASS_PRIORITY",
    });
    expect((await enrolPeople({ classId: next[0].id, name: fam.user.name, phone: fam.phone, userId: fam.user.id, people: [fam.child] })).ok).toBe(true);
    expect((await enrolInClass({ classId: next[0].id, name: "Guest Gita", phone: guestPhone })).ok).toBe(true);
    // Nor may a stranger queue for it in the window.
    expect(await joinClassWaitlist({ classId: next[0].id, name: "New Nina", phone: phone() })).toMatchObject({ ok: false });

    // The window passed: open to everyone.
    await getDb().prepare("UPDATE classes SET priority_ends_on = ? WHERE priority_series = ?").run(addDays(todayISO(), -1), series);
    expect((await enrolInClass({ classId: next[0].id, name: "New Nina", phone: phone() })).ok).toBe(true);
  });

  it("lets a manager at the counter enrol somebody during the window with a reason, logged; never the front desk or a customer", async () => {
    const last = await aClass({ date: addDays(todayISO(), 1), weeks: 2 });
    const series = (await getClass(last[0].id))!.seriesCode!;
    const res = await adminClasses.POST(
      post(
        "http://localhost/api/admin/classes",
        { courtId: await room(), name: "Windowed term", instructor: "Coach Lim", date: addDays(todayISO(), 22), start: 10 * 60, end: 11 * 60, capacity: 6, price: 20, weeks: 2, repeatOf: series, priorityDays: 7 },
        managerCookie
      )
    );
    const [first] = (await res.json()).classes as { id: number }[];
    const body = { classId: first.id, name: "New Nadia", phone: phone() };
    const enrol = (extra: Record<string, unknown>, cookie?: string) => enrolRoute.POST(post("http://localhost/api/classes/enrol", { ...body, ...extra }, cookie));
    // A manager is told they may; the desk and a customer are not.
    const asManager = await enrol({}, managerCookie);
    expect(asManager.status).toBe(409);
    expect(await asManager.json()).toMatchObject({ code: "CLASS_PRIORITY", priorityOverridable: true });
    expect(await (await enrol({}, deskCookie)).json()).not.toHaveProperty("priorityOverridable");
    const desk = await enrol({ priorityOverrideReason: "Sibling of a student" }, deskCookie);
    expect(desk.status).toBe(403);
    expect(await desk.json()).toMatchObject({ code: "CLASS_PRIORITY_MANAGERS" });
    expect((await enrol({ priorityOverrideReason: "Sibling of a student" })).status).toBe(403);
    expect((await enrol({ priorityOverrideReason: "no" }, managerCookie)).status).toBe(400);
    const ok = await enrol({ priorityOverrideReason: "Sibling of a student" }, managerCookie);
    expect(ok.status).toBe(201);
    const code = (await ok.json()).booking.code as string;
    const logged = (await listActivity([venueId])).find((a) => a.action === "class.priority_override" && a.bookingCode === code);
    expect(logged?.adminName).toBe("Mira Manager");
    expect(logged?.detail).toContain("Sibling of a student");
    // A current student needs no reason, and nothing is logged for them.
    const student = phone();
    expect((await enrolInClass({ classId: last[0].id, name: "Student Sam", phone: student })).ok).toBe(true);
    const own = await enrol({ name: "Student Sam", phone: student, priorityOverrideReason: "Not needed here" }, managerCookie);
    expect(own.status).toBe(201);
    const ownCode = (await own.json()).booking.code as string;
    expect((await listActivity([venueId])).some((a) => a.action === "class.priority_override" && a.bookingCode === ownCode)).toBe(false);
  });

  it("is no window at 0 days, and nobody is told", async () => {
    const last = await aClass({ date: addDays(todayISO(), 1), weeks: 2 });
    const series = (await getClass(last[0].id))!.seriesCode!;
    const before = ((await getDb().prepare("SELECT COUNT(*) AS n FROM messages WHERE kind = 'class_next_term'").get()) as { n: number | string }).n;
    const res = await adminClasses.POST(
      post(
        "http://localhost/api/admin/classes",
        { courtId: await room(), name: "Open next term", instructor: "Coach Lim", date: addDays(todayISO(), 21), start: 18 * 60, end: 19 * 60, capacity: 6, price: 20, weeks: 2, repeatOf: series, priorityDays: 0 },
        managerCookie
      )
    );
    expect(res.status).toBe(201);
    const next = (await res.json()).classes as { id: number; priorityEndsOn: string | null }[];
    expect(next[0].priorityEndsOn).toBeNull();
    expect((await enrolInClass({ classId: next[0].id, name: "Anyone", phone: phone() })).ok).toBe(true);
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM messages WHERE kind = 'class_next_term'").get()) as { n: number | string }).n).toBe(before);
  });
});
