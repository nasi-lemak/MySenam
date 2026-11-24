import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { staffViewer, type Viewer } from "../src/lib/attendance";
import { registerUser } from "../src/lib/auth";
import { setCoachLink } from "../src/lib/coach-schedule";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { pruneOldData, retentionDue } from "../src/lib/privacy";
import { MESSAGE_MAX, readText, sendSessionMessage, sendWindow, sessionMessagesFor } from "../src/lib/session-messages";
import { rememberLocale } from "../src/lib/notify";
import { addDays, todayISO } from "../src/lib/time";
import { cancelClassSession, createClassSessions, createCourt, createVenue, enrolInClass, enrolPeople } from "../src/lib/store";
import * as staffRoute from "../src/app/api/admin/session-messages/route";
import * as coachRoute from "../src/app/api/coach/[token]/session-messages/route";
import { POST as bookRoute } from "../src/app/api/bookings/route";

/**
 * A message to everyone booked on one session (lib/session-messages.ts; docs/features/programmes.md#a-message-to-everyone-booked-on-a-session):
 * the venue's staff from the roster and the session's own coach from their link may send one, another coach and another venue's staff may
 * not; from a week before the session until a day after it, three at most; to each booking's email and a child's guardians who asked for
 * copies, in each one's language, through the outbox; a booking without an email is counted and listed for staff to phone; the coach never
 * sees an address or a number; each send is in the activity log; the stored messages go after 90 days.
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
let managerCookie: string;
let deskCookie: string;
let otherCookie: string;
let ownerCookie: string;
let anaToken: string;
let benToken: string;

const phone = () => `0168${String(++n).padStart(6, "0")}`;
const cookieFor = async (adminId: number) => `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(adminId)).token}`;
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.66.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const params = (token: string) => ({ params: Promise.resolve({ token }) });
const staffGet = (cookie: string, kind: string, id: number) => staffRoute.GET(req(`http://localhost/api/admin/session-messages?kind=${kind}&id=${id}`, "GET", cookie));
const staffPost = (cookie: string, body: Record<string, unknown>) => staffRoute.POST(req("http://localhost/api/admin/session-messages", "POST", cookie, body));
const coachGet = (token: string, kind: string, id: number) => coachRoute.GET(req(`http://localhost/api/coach/${token}/session-messages?kind=${kind}&id=${id}`, "GET", null), params(token));
const coachPost = (token: string, body: Record<string, unknown>) => coachRoute.POST(req(`http://localhost/api/coach/${token}/session-messages`, "POST", null, body), params(token));

async function staff(name: string, role: "manager" | "desk", venue: number) {
  const made = await createAdmin({ name, email: `${name.toLowerCase().replace(/\W/g, "")}${++n}@smsg.test`, password: "a long enough password", venueId: venue, role });
  if (!made.ok) throw new Error(made.error);
  return made.admin;
}
async function account(name: string, confirmed = true) {
  const made = await registerUser({ name: `${name} ${++n}`, email: `smsg${n}@smsg.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (confirmed) await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(made.user.id);
  return made.user;
}
/** A class session `k` days ahead, 17:00 to 18:00, in a room of its own, taught by `coach` where given. */
async function aClass(k: number, coach?: { id: number }) {
  const room = await createCourt({ venueId, name: `Studio ${++n}`, sport: "tennis", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({
    courtId: room.court.id,
    name: `Junior tennis ${++n}`,
    instructor: coach ? "" : "Coach Lim",
    ...(coach ? { coachId: coach.id } : {}),
    date: day(k),
    start: H(17),
    end: H(18),
    capacity: 8,
    price: 15,
    weeks: 1,
  });
  if (!made.ok) throw new Error(made.error);
  return made.classes[0];
}
async function enrolled(classId: number, opts: { email?: string; locale?: "en" | "ms" | "zh" | "ta"; name?: string } = {}) {
  const r = await enrolInClass({ classId, name: opts.name ?? `Pupil ${++n}`, phone: phone(), ...(opts.email ? { email: opts.email } : {}) });
  if (!r.ok) throw new Error(r.error);
  if (opts.locale) await rememberLocale([r.booking.id], opts.locale);
  return r.booking;
}
async function lesson(coach: { id: number }, date: string, hour: number, email?: string) {
  const res = await bookRoute(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.67.${++n % 250}.${n % 200}` },
      body: JSON.stringify({ venueId, sport: "tennis", date, start: H(hour), end: H(hour + 1), name: `Pupil ${++n}`, phone: phone(), ...(email ? { email } : {}), coachId: coach.id }),
    })
  );
  const body = await res.json();
  if (res.status !== 201) throw new Error(JSON.stringify(body));
  return { id: body.booking.id as number, code: body.booking.code as string };
}
const mails = async (key: string) =>
  (await getDb().prepare("SELECT recipient, locale, subject, body, channel, kind, booking_id FROM messages WHERE dedupe_key LIKE ? ORDER BY id").all(`sessmsg:${key}:%`)) as {
    recipient: string;
    locale: string;
    subject: string;
    body: string;
    channel: string;
    kind: string;
    booking_id: number;
  }[];

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const made = await createVenue({ name: "Message Club", area: "Bangsar", address: "1 Jalan Pesan", phone: "03-2222 4444" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const other = await createVenue({ name: "Other Club", area: "Cheras", address: "2 Jalan Lain", phone: "0322225555" });
  if (!other.ok) throw new Error("venue");
  const c = await createCourt({ venueId, name: "Court 1", sport: "tennis", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error("court");
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: H(8), until: H(21) }));
  for (const [name, set] of [["Ana Lim", (k: typeof ana) => (ana = k)], ["Ben Tan", (k: typeof ben) => (ben = k)]] as const) {
    const s = await saveCoach(venueId, { name, sports: ["tennis"], rate: 80, hours });
    if (!s.ok) throw new Error(s.error);
    set({ id: s.coach.id, name: s.coach.name });
  }
  const m = await staff("Mei Manager", "manager", venueId);
  const d = await staff("Dino Desk", "desk", venueId);
  const o = await staff("Olive Other", "manager", other.venue.id);
  manager = staffViewer({ id: m.id, name: m.name, role: "manager" });
  desk = staffViewer({ id: d.id, name: d.name, role: "desk" });
  managerCookie = await cookieFor(m.id);
  deskCookie = await cookieFor(d.id);
  otherCookie = await cookieFor(o.id);
  ownerCookie = await cookieFor((await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id);
  anaToken = (await setCoachLink(ana.id, venueId, true))!.link!.pageUrl.split("/coach/")[1];
  benToken = (await setCoachLink(ben.id, venueId, true))!.link!.pageUrl.split("/coach/")[1];
});

describe("who may send, and to whom it goes", () => {
  it("staff at the venue send from the class's roster: one email per address, in each one's language, with the venue's wrapper and number", async () => {
    const cls = await aClass(2);
    const en = await enrolled(cls.id, { email: "lee@smsg.test" });
    const ms = await enrolled(cls.id, { email: "siti@smsg.test", locale: "ms" });
    const zh = await enrolled(cls.id, { email: "wei@smsg.test", locale: "zh" });
    const ta = await enrolled(cls.id, { email: "kumar@smsg.test", locale: "ta" });
    // The same address on two places (a parent who enrolled twice) is written to once.
    await enrolled(cls.id, { email: "LEE@smsg.test" });
    const res = await staffPost(deskCookie, { kind: "class", id: cls.id, text: "Bring a racket: the hall's are being restrung.\nSee you there." });
    expect(res.status).toBe(201);
    const { message } = await res.json();
    expect(message).toMatchObject({ by: "Dino Desk", byKind: "staff", reached: 4, notReached: 0, text: "Bring a racket: the hall's are being restrung.\nSee you there." });
    const written = await mails(String(message.id));
    expect(written.map((m) => m.recipient).sort()).toEqual(["kumar@smsg.test", "lee@smsg.test", "siti@smsg.test", "wei@smsg.test"]);
    expect(written.every((m) => m.channel === "email" && m.kind === "session_message")).toBe(true);
    const by = (email: string) => written.find((m) => m.recipient === email)!;
    expect(by("lee@smsg.test")).toMatchObject({ locale: "en", booking_id: en.id });
    expect(by("lee@smsg.test").subject).toMatch(new RegExp(`^A message from Message Club about ${cls.name} on `));
    expect(by("lee@smsg.test").body).toContain("Bring a racket: the hall's are being restrung.\nSee you there.");
    expect(by("lee@smsg.test").body).toContain("To reply, contact Message Club on 03-2222 4444.");
    expect(by("lee@smsg.test").body).toContain("It is not marketing.");
    expect(by("siti@smsg.test")).toMatchObject({ locale: "ms", booking_id: ms.id });
    expect(by("siti@smsg.test").subject).toMatch(/^Mesej daripada Message Club tentang/);
    expect(by("siti@smsg.test").body).toContain("Untuk membalas, hubungi Message Club di 03-2222 4444.");
    expect(by("wei@smsg.test")).toMatchObject({ locale: "zh", booking_id: zh.id });
    expect(by("wei@smsg.test").body).toContain("如需回复");
    expect(by("kumar@smsg.test")).toMatchObject({ locale: "ta", booking_id: ta.id });
    expect(by("kumar@smsg.test").body).toContain("பதிலளிக்க");
    // The sender's text as written, in every language.
    for (const m of written) expect(m.body).toContain("Bring a racket");
    // The activity log names the session and the counts, never the text.
    const log = (await listActivity([venueId])).find((a) => a.action === "session.messaged" && a.adminName === "Dino Desk");
    expect(log?.detail).toMatch(new RegExp(`^${cls.name} ${cls.date} .*by email to 4, 0 not reached$`));
    expect(log?.detail).not.toContain("racket");
    // A manager may too, and sees what was sent.
    expect((await staffPost(managerCookie, { kind: "class", id: cls.id, text: "Court 3 tonight." })).status).toBe(201);
    const seen = (await (await staffGet(managerCookie, "class", cls.id)).json()).messages;
    expect(seen.sent.map((m: { by: string; text: string }) => [m.by, m.text])).toEqual([
      ["Dino Desk", "Bring a racket: the hall's are being restrung.\nSee you there."],
      ["Mei Manager", "Court 3 tonight."],
    ]);
    expect(seen).toMatchObject({ state: "open", left: 1, limit: 3, reach: { addresses: 4, notReached: 0 } });
    expect(JSON.stringify(seen)).not.toContain("@smsg.test");
  });

  it("another venue's staff are refused, and so are the platform's owners, who may read but not send", async () => {
    const cls = await aClass(2);
    await enrolled(cls.id, { email: "x@smsg.test" });
    expect((await staffPost(otherCookie, { kind: "class", id: cls.id, text: "Hello" })).status).toBe(403);
    expect((await staffGet(otherCookie, "class", cls.id)).status).toBe(403);
    const owner = await staffPost(ownerCookie, { kind: "class", id: cls.id, text: "Hello" });
    expect(owner.status).toBe(403);
    expect((await owner.json()).code).toBe("SMSG_STAFF_ONLY");
    expect((await staffGet(ownerCookie, "class", cls.id)).status).toBe(200);
    expect(await getDb().prepare("SELECT 1 FROM session_messages WHERE kind = 'class' AND session_id = ?").get(cls.id)).toBeFalsy();
  });

  it("the session's own coach sends from their link, for a lesson and a class they teach; another coach is told it is not found", async () => {
    const date = day(3);
    const mine = await lesson(ana, date, 10, "pupil-ana@smsg.test");
    const his = await lesson(ben, date, 11, "pupil-ben@smsg.test");
    const sent = await coachPost(anaToken, { kind: "lesson", id: mine.id, text: "Meet at court 2, please." });
    expect(sent.status).toBe(201);
    const { message } = await sent.json();
    expect(message).toMatchObject({ by: "Ana Lim", byKind: "coach", reached: 1, notReached: 0 });
    expect((await mails(String(message.id))).map((m) => m.recipient)).toEqual(["pupil-ana@smsg.test"]);
    expect((await mails(String(message.id)))[0].subject).toContain("the lesson with Ana Lim");
    // Ben's lesson is not Ana's: not found, to read or to send; and Ana's is not Ben's.
    expect((await coachPost(anaToken, { kind: "lesson", id: his.id, text: "Hi" })).status).toBe(404);
    expect((await coachGet(anaToken, "lesson", his.id)).status).toBe(404);
    expect((await coachPost(benToken, { kind: "lesson", id: mine.id, text: "Hi" })).status).toBe(404);
    // A class Ana teaches; one with only a typed instructor is no coach's.
    const taught = await aClass(4, ana);
    await enrolled(taught.id, { email: "class-ana@smsg.test" });
    expect((await coachPost(anaToken, { kind: "class", id: taught.id, text: "Warm up from 16:50." })).status).toBe(201);
    expect((await coachPost(benToken, { kind: "class", id: taught.id, text: "Hi" })).status).toBe(404);
    const typed = await aClass(4);
    await enrolled(typed.id, { email: "typed@smsg.test" });
    expect((await coachPost(anaToken, { kind: "class", id: typed.id, text: "Hi" })).status).toBe(404);
    // In the venue's activity log under the coach's name, at their own link.
    const log = (await listActivity([venueId])).filter((a) => a.action === "session.messaged" && a.adminName === "Ana Lim");
    expect(log).toHaveLength(2);
    expect(log.every((a) => a.adminId === null && a.detail?.endsWith("at their own link"))).toBe(true);
    // Desk staff see the coach's message on the lesson.
    const seen = (await (await staffGet(deskCookie, "lesson", mine.id)).json()).messages;
    expect(seen.sent).toMatchObject([{ by: "Ana Lim", byKind: "coach", text: "Meet at court 2, please.", reached: 1 }]);
  });

  it("a child's place goes to the guardian who booked it and to another guardian who asked for copies, naming the child; never to anybody not booked", async () => {
    const cls = await aClass(2);
    const mum = await account("Mum");
    const dad = await account("Dad");
    const aunt = await account("Aunt");
    const unconfirmed = await account("Uncle", false);
    const kid = await addManaged(mum.id, { displayName: "Aina Binti Ali", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const g = getDb().prepare("INSERT INTO participant_guardians (participant_id, user_id, relationship, authority_declared_at, provenance, reminder_copy) VALUES (?, ?, 'parent', now(), 'online', ?)");
    await g.run(kid.person.id, dad.id, true);
    // A guardian who did not ask for copies, and one whose address is not proved, are not written to.
    await g.run(kid.person.id, aunt.id, false);
    await g.run(kid.person.id, unconfirmed.id, true);
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, email: mum.email, userId: mum.id, people: [{ id: kid.person.id, name: kid.person.displayName }] });
    expect(made.ok).toBe(true);
    // Somebody on another class is not booked on this one.
    const elsewhere = await aClass(2);
    await enrolled(elsewhere.id, { email: "elsewhere@smsg.test" });
    const sent = await sendSessionMessage(manager, { kind: "class", id: cls.id }, { text: "No class shoes, no court." });
    if (!sent.ok) throw new Error(sent.error);
    expect(sent.message).toMatchObject({ reached: 2, notReached: 0 });
    const written = await mails(String(sent.message.id));
    expect(written.map((m) => m.recipient).sort()).toEqual([dad.email, mum.email].sort());
    for (const m of written) expect(m.body).toContain("the place booked for Aina Binti Ali");
  });

  it("a booking without an email is counted as not reached and listed for staff to phone; the coach sees the counts, never an address or a number", async () => {
    const cls = await aClass(3, ben);
    await enrolled(cls.id, { email: "has-mail@smsg.test" });
    const noMail = await enrolled(cls.id, { name: "Rahim No Mail" });
    const before = (await (await staffGet(deskCookie, "class", cls.id)).json()).messages;
    expect(before.reach).toEqual({ addresses: 1, notReached: 1 });
    expect(before.notReachedPeople).toEqual([{ bookingId: noMail.id, name: "Rahim No Mail", forName: null, phone: noMail.phone }]);
    const sent = await coachPost(benToken, { kind: "class", id: cls.id, text: "Kit check at 16:45." });
    expect(sent.status).toBe(201);
    const posted = await sent.json();
    expect(posted.message).toMatchObject({ reached: 1, notReached: 1 });
    expect(posted.message.notReachedPeople).toBeUndefined();
    // Staff: who was not reached, with the number to ring.
    const staffSees = (await (await staffGet(deskCookie, "class", cls.id)).json()).messages;
    expect(staffSees.sent[0]).toMatchObject({ reached: 1, notReached: 1, notReachedPeople: [{ bookingId: noMail.id, name: "Rahim No Mail", phone: noMail.phone }] });
    // The coach: counts only.
    const coachSees = await (await coachGet(benToken, "class", cls.id)).json();
    expect(coachSees.messages.sent[0]).toMatchObject({ reached: 1, notReached: 1 });
    expect(coachSees.messages.notReachedPeople).toBeUndefined();
    const raw = JSON.stringify(coachSees) + JSON.stringify(posted);
    expect(raw).not.toContain("has-mail@smsg.test");
    expect(raw).not.toContain(noMail.phone);
    expect(raw).not.toContain("Rahim");
    // The row keeps booking ids only.
    const row = (await getDb().prepare("SELECT reached, not_reached FROM session_messages WHERE id = ?").get(posted.message.id)) as { reached: number; not_reached: string };
    expect(row).toEqual({ reached: 1, not_reached: JSON.stringify([noMail.id]) });
  });
});

describe("the window, the limit and what may be sent", () => {
  it("opens 7 days before the session and closes a day after it ends, on the venue's clock", async () => {
    const cls = await aClass(9);
    await enrolled(cls.id, { email: "early@smsg.test" });
    // Nine days ahead: too early, by the route and the library.
    const early = await staffPost(managerCookie, { kind: "class", id: cls.id, text: "Too soon" });
    expect(early.status).toBe(403);
    expect((await early.json()).code).toBe("SMSG_EARLY");
    const info = { date: cls.date, startMin: H(17), endMin: H(18), zone: ZONE, cancelled: false };
    expect(sendWindow(info, at(addDays(cls.date, -7), "16:59")).state).toBe("early");
    expect(sendWindow(info, at(addDays(cls.date, -7), "17:00")).state).toBe("open");
    expect(sendWindow(info, at(addDays(cls.date, 1), "18:00")).state).toBe("open");
    expect(sendWindow(info, at(addDays(cls.date, 1), "18:01")).state).toBe("closed");
    expect((await sendSessionMessage(desk, { kind: "class", id: cls.id }, { text: "In time" }, at(addDays(cls.date, -7), "17:00"))).ok).toBe(true);
    const late = await sendSessionMessage(desk, { kind: "class", id: cls.id }, { text: "Too late" }, at(addDays(cls.date, 1), "18:01"));
    expect(late).toMatchObject({ ok: false, code: "SMSG_CLOSED", vars: { until: `${addDays(cls.date, 1)} 18:00` } });
    const view = await sessionMessagesFor(desk, { kind: "class", id: cls.id }, at(addDays(cls.date, 2), "09:00"));
    expect(view).toMatchObject({ state: "closed", opensAt: `${addDays(cls.date, -7)} 17:00`, closesAt: `${addDays(cls.date, 1)} 18:00` });
  });

  it("takes three messages a session and refuses a fourth, from whoever sends it", async () => {
    const cls = await aClass(1, ana);
    await enrolled(cls.id, { email: "limit@smsg.test" });
    expect((await staffPost(deskCookie, { kind: "class", id: cls.id, text: "One" })).status).toBe(201);
    expect((await coachPost(anaToken, { kind: "class", id: cls.id, text: "Two" })).status).toBe(201);
    expect((await staffPost(managerCookie, { kind: "class", id: cls.id, text: "Three" })).status).toBe(201);
    const fourth = await coachPost(anaToken, { kind: "class", id: cls.id, text: "Four" });
    expect(fourth.status).toBe(409);
    expect(await fourth.json()).toMatchObject({ code: "SMSG_LIMIT", vars: { limit: 3 } });
    expect((await staffPost(managerCookie, { kind: "class", id: cls.id, text: "Four" })).status).toBe(409);
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM session_messages WHERE kind = 'class' AND session_id = ?").get(cls.id)) as { n: number }).n).toBe(3);
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE recipient = 'limit@smsg.test' AND kind = 'session_message'").get()) as { n: number }).n).toBe(3);
    // Three at once still make three.
    const other = await aClass(1);
    await enrolled(other.id, { email: "race@smsg.test" });
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => sendSessionMessage(desk, { kind: "class", id: other.id }, { text: `Race ${i}` })));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.code === "SMSG_LIMIT")).toBe(true);
  });

  it("is plain text up to 500 characters, with nothing attached, about a session with people booked and not called off", async () => {
    expect(readText("  Hello\r\nthere  ")).toBe("Hello\nthere");
    for (const bad of ["", "   ", "x".repeat(MESSAGE_MAX + 1), "bell\u0007", 42, null]) expect(readText(bad)).toMatchObject({ ok: false, code: "SMSG_TEXT" });
    expect(readText("x".repeat(MESSAGE_MAX))).toBe("x".repeat(MESSAGE_MAX));
    const cls = await aClass(2);
    await enrolled(cls.id, { email: "plain@smsg.test" });
    expect((await staffPost(deskCookie, { kind: "class", id: cls.id, text: "x".repeat(501) })).status).toBe(400);
    const attached = await staffPost(deskCookie, { kind: "class", id: cls.id, text: "See the file", attachment: "data:application/pdf;base64,AAAA" });
    expect(attached.status).toBe(400);
    expect((await attached.json()).code).toBe("SMSG_TEXT_ONLY");
    const empty = await aClass(2);
    expect(await (await staffPost(deskCookie, { kind: "class", id: empty.id, text: "Anyone?" })).json()).toMatchObject({ code: "SMSG_NOBODY" });
    const off = await aClass(2);
    await enrolled(off.id, { email: "off@smsg.test" });
    expect((await cancelClassSession(off.id)).ok).toBe(true);
    const cancelled = await staffPost(deskCookie, { kind: "class", id: off.id, text: "Hello" });
    expect(cancelled.status).toBe(409);
    expect((await cancelled.json()).code).toBe("SMSG_CANCELLED");
    expect((await staffGet(deskCookie, "class", 99999999)).status).toBe(404);
  });
});

describe("how long it is kept", () => {
  it("deletes a stored message 90 days after it was sent", async () => {
    expect((await retentionDue()).find((l) => l.what === "Messages to everyone booked on a session")).toMatchObject({ days: 90, action: "deleted" });
    const cls = await aClass(2);
    await enrolled(cls.id, { email: "keep@smsg.test" });
    const sent = await sendSessionMessage(desk, { kind: "class", id: cls.id }, { text: "Kept a while" });
    if (!sent.ok) throw new Error(sent.error);
    const db = getDb();
    await pruneOldData();
    expect(await db.prepare("SELECT 1 FROM session_messages WHERE id = ?").get(sent.message.id)).toBeTruthy();
    await db.prepare("UPDATE session_messages SET sent_at = now() - interval '91 days' WHERE id = ?").run(sent.message.id);
    await pruneOldData();
    expect(await db.prepare("SELECT 1 FROM session_messages WHERE id = ?").get(sent.message.id)).toBeFalsy();
  });
});
