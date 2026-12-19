import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { POST as create } from "../src/app/api/plans/route";
import { POST as propose } from "../src/app/api/plans/[id]/court/route";
import { POST as shareBooking } from "../src/app/api/plans/[id]/booking/route";
import { GET as calendar } from "../src/app/api/plans/[id]/calendar/route";
import { GET as host } from "../src/app/api/plans/[id]/host/route";
import { POST as recover } from "../src/app/api/plans/[id]/recover/route";
import { recoverGroupPlan } from "../src/lib/group-plan-recovery";
import { GET as game } from "../src/app/api/plans/[id]/game/route";
import { GET as payment } from "../src/app/api/plans/[id]/payment/route";
import { GET as payShare, POST as togglePayShare } from "../src/app/api/plans/[id]/payment-share/route";
import { POST as follow } from "../src/app/api/plans/[id]/follow/route";
import { POST as setVoting } from "../src/app/api/plans/[id]/voting/route";
import { POST as interest } from "../src/app/api/plans/[id]/interest/route";
import { groupPlanInterest, setGroupPlanInterest } from "../src/lib/group-plan-interest";
import { followedPlans, groupPlanNoticeStillAllowed, planFollowStatus, queueGroupPlanNotices, setPlanFollow } from "../src/lib/group-plan-notices";
import { groupPlanPaymentShare, groupPlanPaymentSharePath, setGroupPlanPaymentShare } from "../src/lib/group-plan-payment-share";
import { splitBooking, closeSplit, splitFor } from "../src/lib/splits";
import { savePaymentSettings } from "../src/lib/payments";
import { openGame } from "../src/lib/games";
import { groupPlanGoogleCalendar, groupPlanIcs } from "../src/lib/group-plan-calendar";
import { groupBookingReady, linkGroupBooking, standingGroupBooking } from "../src/lib/group-plan-booking";
import { groupCourtProposal, proposeGroupCourt, readCourtProposal } from "../src/lib/group-plan-court";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { PATCH as close, POST as vote } from "../src/app/api/plans/[id]/route";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { savePlayIntent } from "../src/lib/play-intents";
import { groupPlan, MAX_PLAN_BALLOTS, ownedPlans, planExpiry, PLAN_VOTER_COOKIE, pruneGroupPlans, readPlanInput, setPlanVoting } from "../src/lib/group-plans";
import { addDays, todayISO } from "../src/lib/time";

function input() {
  return {
    sport: "badminton", area: "Petaling Jaya", fromHour: 18, toHour: 21, minutes: 60, people: 4,
    dates: [addDays(todayISO(), 1), addDays(todayISO(), 2)],
  };
}

function request(path: string, method: string, body?: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function user(n: number) {
  const made = await registerUser({ name: `Organiser ${n}`, email: `group-planner-${n}@example.my`, phone: `017555000${n}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  const session = await createSession(made.user.id);
  return { id: made.user.id, cookie: `${SESSION_COOKIE}=${session.token}` };
}

describe("group date polls", () => {
  it("validates distinct dates and omits precise location and identity from the saved choices", () => {
    const values = input();
    expect(readPlanInput({ ...values, dates: [values.dates[0], values.dates[0]] })).toBeNull();
    expect(readPlanInput({ ...values, dates: ["2027-02-30", values.dates[1]] })).toBeNull();
    expect(readPlanInput({ ...values, fromHour: 22 })).toBeNull();
    expect(readPlanInput({ ...values, near: "3.1,101.6", taking: "12" })).toEqual({
      choices: { sport: values.sport, area: values.area, fromHour: 18, toHour: 21, minutes: 60, people: 4 },
      dates: values.dates,
    });
  });

  it("keeps an optional plan name the organiser gives, refusing one too long or carrying contact details (B300)", async () => {
    const organiser = await user(90);
    const values = input();
    expect(readPlanInput(values)).not.toHaveProperty("name");
    const long = await create(request("/api/plans", "POST", { ...values, name: "x".repeat(61) }, organiser.cookie));
    expect(long.status).toBe(400);
    expect(await long.json()).toMatchObject({ code: "PLAN_NAME_LONG" });
    const contact = await create(request("/api/plans", "POST", { ...values, name: "Call 0123456789" }, organiser.cookie));
    expect(contact.status).toBe(400);
    expect(await contact.json()).toMatchObject({ code: "PLAN_NAME_CONTACT" });
    const named = await create(request("/api/plans", "POST", { ...values, name: "  Thursday   crew " }, organiser.cookie));
    expect(named.status).toBe(201);
    const id = (await named.json()).path.split("/").at(-1) as string;
    expect((await groupPlan(id, null))?.name).toBe("Thursday crew");
    expect((await ownedPlans(organiser.id)).map(p => p.name)).toContain("Thursday crew");
    const plain = await create(request("/api/plans", "POST", values, organiser.cookie));
    const plainId = (await plain.json()).path.split("/").at(-1) as string;
    expect((await groupPlan(plainId, null))?.name).toBeNull();
  });

  it("creates for an organiser, changes an anonymous ballot, and closes only for the owner", async () => {
    const organiser = await user(1);
    const other = await user(2);
    const values = input();
    expect((await create(request("/api/plans", "POST", values))).status).toBe(401);
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}`;
    const first = await vote(request(path, "POST", { option: 0 }), context);
    expect(first.status).toBe(200);
    const browser = first.cookies.get(PLAN_VOTER_COOKIE)!;
    expect(browser.httpOnly).toBe(true);
    expect((await groupPlan(id, organiser.id, browser.value))?.voted).toBe(0);
    expect((await vote(request(path, "POST", { option: 1 }, `${browser.name}=${browser.value}`), context)).status).toBe(200);
    const view = await groupPlan(id, null);
    expect(view?.options.map(o => o.votes)).toEqual([0, 1]);
    expect(view).toMatchObject({ owner: false, voted: null });
    expect(view?.options[0].path).toContain("people=4");
    expect(view).not.toHaveProperty("owner_id");
    expect((await close(request(path, "PATCH", undefined, other.cookie), context)).status).toBe(404);
    expect((await close(request(path, "PATCH", undefined, organiser.cookie), context)).status).toBe(200);
    expect((await vote(request(path, "POST", { option: 0 }), context)).status).toBe(409);
    expect((await groupPlan(id, organiser.id))?.closed).toBe(true);
    await getDb().prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 day' WHERE id = ?").run(id);
    expect(await groupPlan(id, organiser.id)).toBeNull();
    await pruneGroupPlans();
    expect(await getDb().prepare("SELECT plan_id FROM group_plan_votes WHERE plan_id = ?").get(id)).toBeUndefined();
  });
  it("only lets the organiser finalise a valid future date, and never changes a closed selection", async () => {
    const organiser = await user(3);
    const other = await user(4);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}`;
    expect((await close(request(path, "PATCH", { option: 1 }), context)).status).toBe(401);
    expect((await close(request(path, "PATCH", { option: 1 }, other.cookie), context)).status).toBe(404);
    expect((await close(request(path, "PATCH", { option: "1" }, organiser.cookie), context)).status).toBe(400);
    expect((await close(request(path, "PATCH", { option: 2 }, organiser.cookie), context)).status).toBe(404);
    expect((await groupPlan(id, null))?.selected).toBeNull();
    expect((await close(request(path, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlan(id, null)).toMatchObject({ closed: true, selected: 1, owner: false });
    expect((await close(request(path, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect((await close(request(path, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(404);
    expect((await vote(request(path, "POST", { option: 0 }), context)).status).toBe(409);
    expect((await groupPlan(id, null))?.selected).toBe(1);
  });

  it("refuses to select a date that has passed since poll creation", async () => {
    const organiser = await user(5);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    await getDb().prepare("UPDATE group_plans SET dates = ? WHERE id = ?").run(JSON.stringify([addDays(todayISO(), -1), addDays(todayISO(), 2)]), id);
    const context = { params: Promise.resolve({ id }) };
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(404);
    expect(await groupPlan(id, null)).toMatchObject({ closed: false, selected: null });
  });
  it("records optional verified pre-booking interest privately, separately from votes and money", async () => {
    const organiser = await user(29);
    const friend = await user(30);
    const visitor = await user(31);
    const db = getDb();
    await db.prepare("UPDATE users SET email_confirmed_at = NULL WHERE id = ?").run(friend.id);
    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(visitor.id);
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}/interest`;
    const response = { interested: true, revision: 0 };
    expect(await groupPlanInterest(id, organiser.id, 0)).toBeNull();
    expect(await setGroupPlanInterest(id, visitor.id, 0, true)).toBe("closed");
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 0 });
    expect(await groupPlanInterest(id, null, 0)).toEqual({ owner: false, mine: false, access: "signIn" });
    expect((await interest(request(path, "POST", response), context)).status).toBe(401);
    expect((await interest(request(path, "POST", { interested: "true", revision: 0 }, friend.cookie), context)).status).toBe(400);
    expect((await interest(request(path, "POST", response, friend.cookie), context)).status).toBe(403);
    expect(await groupPlanInterest(id, friend.id, 0)).toEqual({ owner: false, mine: false, access: "confirmEmail" });
    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    expect(await setGroupPlanInterest(id, organiser.id, 0, true)).toBe("closed");
    expect(await setGroupPlanInterest(id, friend.id, 1, true)).toBe("closed");
    const financialRows = async () => db.prepare(`SELECT
      (SELECT COUNT(*)::int FROM bookings) AS bookings,
      (SELECT COUNT(*)::int FROM online_payments) AS payments,
      (SELECT COUNT(*)::int FROM open_games) AS games`).get();
    const before = await financialRows();
    const posted = await interest(request(path, "POST", response, friend.cookie), context);
    expect(posted.status).toBe(200);
    expect(posted.headers.get("cache-control")).toContain("no-store");
    expect(await posted.json()).toEqual({ ok: true });
    expect(await setGroupPlanInterest(id, friend.id, 0, true)).toBe("ok");
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 1 });
    expect(await groupPlanInterest(id, friend.id, 0)).toEqual({ owner: false, mine: true, access: "yes" });
    expect(await groupPlanInterest(id, visitor.id, 0)).toEqual({ owner: false, mine: false, access: "yes" });
    expect(await groupPlanInterest(id, null, 0)).toEqual({ owner: false, mine: false, access: "signIn" });
    expect((await groupPlan(id, organiser.id))?.options.map(o => o.votes)).toEqual([0, 0]);
    expect(await financialRows()).toEqual(before);

    // An account may withdraw its own response, not a friend's; a stale revision cannot withdraw a current response.
    expect(await setGroupPlanInterest(id, visitor.id, 0, false)).toBe("ok");
    expect(await setGroupPlanInterest(id, friend.id, 1, false)).toBe("closed");
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 1 });
    expect((await interest(request(path, "POST", { interested: false, revision: 0 }, friend.cookie), context)).status).toBe(200);
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 0 });
    expect(await setGroupPlanInterest(id, friend.id, 0, true)).toBe("ok");
    const out = (await exportCustomerData(friend.id))!;
    expect(out.groupPlanInterests).toHaveLength(1);
    expect(JSON.stringify(out.groupPlanInterests)).not.toContain(id);
    expect((await eraseCustomer(friend.id)).ok).toBe(true);
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 0 });
    expect(await setGroupPlanInterest(id, visitor.id, 0, true)).toBe("ok");

    // An open plan with a past selected window cannot accept new responses.
    await db.prepare("UPDATE group_plans SET dates = ? WHERE id = ?")
      .run(JSON.stringify([addDays(todayISO(), -1), values.dates[1]]), id);
    expect(await groupPlanInterest(id, organiser.id, 0)).toBeNull();
    expect(await setGroupPlanInterest(id, visitor.id, 0, true)).toBe("closed");
    await db.prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 day' WHERE id = ?").run(id);
    expect(await groupPlanInterest(id, visitor.id, 0)).toBeNull();
    await pruneGroupPlans();
    expect(await db.prepare("SELECT 1 FROM group_plan_interests WHERE plan_id = ?").get(id)).toBeUndefined();
  });

  it("validates proposal identifiers without accepting price or arbitrary paths", () => {
    expect(readCourtProposal({ venueId: 1, courtId: 2, startMin: 1080, price: 1, path: "https://example.com" }))
      .toEqual({ venueId: 1, courtId: 2, startMin: 1080 });
    expect(readCourtProposal({ venueId: "1", courtId: 2, startMin: 1080 })).toBeNull();
    expect(readCourtProposal({ venueId: 1, courtId: 2, startMin: 1440 })).toBeNull();
    expect(readCourtProposal({ venueId: 1, courtId: 2, startMin: 1080.5 })).toBeNull();
  });

  it("shares an owner-selected live court without granting booking authority", async () => {
    const organiser = await user(6);
    const other = await user(7);
    const venue = await createVenue({ name: "Group proposal arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court A", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}/court`;
    const choice = { venueId: venue.venue.id, courtId: court.court.id, startMin: 18 * 60 };
    expect((await propose(request(path, "POST", choice), context)).status).toBe(401);
    expect((await propose(request(path, "POST", choice, organiser.cookie), context)).status).toBe(409);
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    expect((await propose(request(path, "POST", choice, other.cookie), context)).status).toBe(409);
    expect(await proposeGroupCourt(id, organiser.id, choice, [])).toBe(false);
    expect((await propose(request(path, "POST", { ...choice, startMin: 12 * 60 }, organiser.cookie), context)).status).toBe(409);
    expect((await propose(request(path, "POST", choice, organiser.cookie), context)).status).toBe(200);
    const plan = (await groupPlan(id, null))!;
    const proposal = await groupCourtProposal(plan);
    expect(proposal).toMatchObject({ venueName: "Group proposal arena", courtName: "Court A", startMin: 1080, endMin: 1140 });
    expect(proposal?.path).toContain("via=shared");
    expect(proposal?.path).toContain(`date=${values.dates[0]}`);
    expect(proposal?.path).not.toContain(id);
    expect(await groupCourtProposal(plan, [])).toBeNull();
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(venue.venue.id);
    expect(await groupCourtProposal(plan)).toBeNull();
    expect((await propose(request(path, "POST", choice, organiser.cookie), context)).status).toBe(409);
  });
  it("does not treat an unpaid temporary hold as confirmed", () => {
    const held = { status: "confirmed", payment_status: "unpaid", deposit_paid: 0, hold_until: "2027-01-01 00:00:00" };
    expect(standingGroupBooking(held)).toBe(false);
    expect(standingGroupBooking({ ...held, payment_status: "paid" })).toBe(true);
    expect(standingGroupBooking({ ...held, deposit_paid: "10.00" })).toBe(true);
    expect(standingGroupBooking({ ...held, hold_until: null })).toBe(true);
    expect(standingGroupBooking({ ...held, status: "cancelled", payment_status: "paid" })).toBe(false);
  });

  it("links only a matching standing booking of the organiser and stops reporting confirmation if ownership changes or it is cancelled", async () => {
    const organiser = await user(8);
    const other = await user(9);
    const venue = await createVenue({ name: "Group booking arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court B", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}/booking`;
    const choice = { venueId: venue.venue.id, courtId: court.court.id, startMin: 1080 };
    const originalVote = await vote(request(`/api/plans/${id}`, "POST", { option: 0 }), context);
    expect(originalVote.status).toBe(200);
    const originalVoter = originalVote.cookies.get(PLAN_VOTER_COOKIE)!;
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(other.id);
    expect(await setGroupPlanInterest(id, other.id, 0, true)).toBe("ok");
    expect(await groupPlanInterest(id, organiser.id, 0)).toEqual({ owner: true, count: 1 });
    expect((await propose(request(`/api/plans/${id}/court`, "POST", choice, organiser.cookie), context)).status).toBe(200);
    expect((await shareBooking(request(path, "POST", {}), context)).status).toBe(401);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(409);

    const made = await createBooking({ courtId: court.court.id, date: values.dates[0], start: 1080, minutes: 60,
      name: "Organiser 9", phone: "0175550009", email: "group-planner-9@example.my", userId: other.id });
    if (!made.ok) throw new Error(JSON.stringify(made));
    const booking = made.booking;
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(booking.id);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(409);
    expect((await shareBooking(request(path, "POST", {}, other.cookie), context)).status).toBe(409);
    // Arrange a directly owned matching row for the remaining state transitions.
    await getDb().prepare("UPDATE bookings SET user_id = ?, payment_status = 'unpaid', hold_until = datetime('now', '+15 minutes') WHERE id = ?")
      .run(organiser.id, booking.id);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(409);
    await getDb().prepare("UPDATE bookings SET hold_until = NULL WHERE id = ?").run(booking.id);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(409);
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(booking.id);
    expect(await linkGroupBooking(id, organiser.id, [])).toBe(false);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(200);
    expect((await shareBooking(request(path, "POST", {}, organiser.cookie), context)).status).toBe(200);

    expect(await groupPlanInterest(id, organiser.id, 0)).toBeNull();
    expect(await setGroupPlanInterest(id, other.id, 0, true)).toBe("closed");
    expect(await getDb().prepare("SELECT 1 FROM group_plan_interests WHERE plan_id = ?").get(id)).toBeUndefined();
    const recoveryPath = `/api/plans/${id}/recover`;
    expect((await recover(request(recoveryPath, "POST", { option: 1, revision: 0 }), context)).status).toBe(401);
    expect((await recover(request(recoveryPath, "POST", { option: 1, revision: 0 }, other.cookie), context)).status).toBe(409);
    expect((await recover(request(recoveryPath, "POST", { option: 1, revision: 0 }, organiser.cookie), context)).status).toBe(409);
    const publicPlan = (await groupPlan(id, null))!;
    expect(publicPlan.linked).toBe(true);
    expect(publicPlan).not.toHaveProperty("linked_booking_id");
    const shared = await groupCourtProposal(publicPlan);
    expect(shared).toEqual({ venueName: "Group booking arena", courtName: "Court B", startMin: 1080, endMin: 1140, state: "confirmed", calendarAvailable: true, gameAvailable: false, path: null,
      venueAddress: "Test", arrivalPath: `/venue/${venue.venue.id}#getting-here` });
    expect(JSON.stringify(shared)).not.toContain(booking.code);
    expect(JSON.stringify(shared)).not.toContain(booking.phone);
    const calendarPath = `/api/plans/${id}/calendar`;
    const event = await calendar(request(calendarPath, "GET"), context);
    expect(event.status).toBe(200);
    expect(event.headers.get("content-type")).toContain("text/calendar");
    expect(event.headers.get("cache-control")).toContain("no-store");
    const ics = await event.text();
    expect(ics).toContain("SUMMARY:Court B @ Group booking arena");
    for (const secret of [booking.code, booking.phone, id]) expect(ics).not.toContain(secret);
    const google = await calendar(request(calendarPath + "?format=google", "GET"), context);
    expect(google.status).toBe(303);
    expect(new URL(google.headers.get("location")!).hostname).toBe("calendar.google.com");
    expect(google.headers.get("referrer-policy")).toBe("no-referrer");
    expect(google.headers.get("location")).not.toContain(id);

    const hostPath = `/api/plans/${id}/host`;
    expect((await host(request(hostPath, "GET"), context)).status).toBe(404);
    expect((await host(request(hostPath, "GET", undefined, other.cookie), context)).status).toBe(404);
    const handoff = await host(request(hostPath, "GET", undefined, organiser.cookie), context);
    expect(handoff.status).toBe(303);
    expect(handoff.headers.get("location")).toBe(`/games?booking=${encodeURIComponent(booking.code)}&groupPlan=1`);
    expect((await propose(request(`/api/plans/${id}/court`, "POST", { ...choice, startMin: 1140 }, organiser.cookie), context)).status).toBe(409);

    const paymentPath = `/api/plans/${id}/payment`;
    expect((await payment(request(paymentPath, "GET"), context)).status).toBe(404);
    expect((await payment(request(paymentPath, "GET", undefined, other.cookie), context)).status).toBe(404);
    const manage = await payment(request(paymentPath, "GET", undefined, organiser.cookie), context);
    expect(manage.status).toBe(303);
    expect(manage.headers.get("location")).toBe(`/my-booking?code=${encodeURIComponent(booking.code)}`);
    const gamePath = `/api/plans/${id}/game`;
    expect((await game(request(gamePath, "GET", undefined, organiser.cookie), context)).status).toBe(404);
    const opened = await openGame(organiser.id, { bookingCode: booking.code, spots: 1, level: null, share: 0, autoAccept: false, visibility: "private" });
    if (!opened.ok) throw new Error(JSON.stringify(opened));
    const gameId = opened.game.id;
    expect((await game(request(gamePath, "GET"), context)).status).toBe(404);
    expect((await game(request(gamePath, "GET", undefined, other.cookie), context)).status).toBe(404);
    expect((await groupCourtProposal(publicPlan, undefined, other.id))?.gameAvailable).toBe(false);
    const ownerGame = await game(request(gamePath, "GET", undefined, organiser.cookie), context);
    expect(ownerGame.status).toBe(303);
    expect(ownerGame.headers.get("location")).toBe(`/games?game=${gameId}`);
    expect((await groupCourtProposal(publicPlan, undefined, organiser.id))?.gameAvailable).toBe(true);
    // An active accepted place is sufficient to read the existing private game.
    await getDb().prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, 'accepted')").run(gameId, other.id);
    const playerGame = await game(request(gamePath, "GET", undefined, other.cookie), context);
    expect(playerGame.status).toBe(303);
    expect(playerGame.headers.get("location")).toBe(`/games?game=${gameId}`);
    await getDb().prepare("UPDATE open_game_players SET status = 'removed' WHERE game_id = ? AND user_id = ?").run(gameId, other.id);
    expect((await game(request(gamePath, "GET", undefined, other.cookie), context)).status).toBe(404);

    await getDb().prepare("UPDATE bookings SET user_id = ? WHERE id = ?").run(other.id, booking.id);
    expect((await groupCourtProposal(publicPlan))?.state).toBe("unavailable");
    await getDb().prepare("UPDATE bookings SET user_id = ?, status = 'cancelled' WHERE id = ?").run(organiser.id, booking.id);
    expect((await groupCourtProposal(publicPlan))?.state).toBe("unavailable");
    expect((await calendar(request(calendarPath, "GET"), context)).status).toBe(404);
    expect((await host(request(hostPath, "GET", undefined, organiser.cookie), context)).status).toBe(404);
    expect((await game(request(gamePath, "GET", undefined, organiser.cookie), context)).status).toBe(404);
    expect((await payment(request(paymentPath, "GET", undefined, organiser.cookie), context)).status).toBe(404);
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(venue.venue.id);
    expect(await groupCourtProposal(publicPlan)).toBeNull();
    expect(await recoverGroupPlan(id, organiser.id, 1, 0, [])).toBe(false);
    await getDb().prepare("UPDATE venues SET access = 'public' WHERE id = ?").run(venue.venue.id);
    const expiry = await getDb().prepare("SELECT expires_at FROM group_plans WHERE id = ?").get(id);
    expect((await recover(request(recoveryPath, "POST", { option: 1, revision: 0 }, organiser.cookie), context)).status).toBe(200);
    const restarted = (await groupPlan(id, null))!;
    expect(restarted).toMatchObject({ id, linked: false, selected: 1, revision: 1, closed: true });
    expect(await groupPlanInterest(id, organiser.id, 1)).toEqual({ owner: true, count: 0 });
    expect(await setGroupPlanInterest(id, other.id, 0, true)).toBe("closed");
    expect(await setGroupPlanInterest(id, other.id, 1, true)).toBe("ok");
    expect(restarted.options.map(o => o.votes)).toEqual(publicPlan.options.map(o => o.votes));
    expect(await getDb().prepare("SELECT expires_at FROM group_plans WHERE id = ?").get(id)).toEqual(expiry);
    expect(await groupCourtProposal(publicPlan)).toBeNull();
    expect(await groupCourtProposal(restarted)).toBeNull();
    expect((await recover(request(recoveryPath, "POST", { option: 1, revision: 0 }, organiser.cookie), context)).status).toBe(409);
    expect(await proposeGroupCourt(id, organiser.id, choice)).toBe(false);
    expect(await linkGroupBooking(id, organiser.id)).toBe(false);
    expect(await proposeGroupCourt(id, organiser.id, choice, undefined, 1)).toBe(true);
    const replacement = await createBooking({ courtId: court.court.id, date: values.dates[1], start: 1080, minutes: 60,
      name: "Organiser 8", phone: "0175550008", email: "group-planner-8@example.my", userId: organiser.id });
    if (!replacement.ok) throw new Error(JSON.stringify(replacement));
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(replacement.booking.id);
    expect(await linkGroupBooking(id, organiser.id, undefined, 1)).toBe(true);
    expect(await getDb().prepare("SELECT 1 FROM group_plan_interests WHERE plan_id = ?").get(id)).toBeUndefined();
    expect((await groupCourtProposal((await groupPlan(id, null))!))?.state).toBe("confirmed");
    expect(await getDb().prepare("SELECT status, payment_status FROM bookings WHERE id = ?").get(booking.id))
      .toEqual({ status: "cancelled", payment_status: "paid" });
    const freshDates = [addDays(todayISO(), 4), addDays(todayISO(), 5)];
    expect((await recover(request(recoveryPath, "POST", { dates: freshDates, revision: 1 }, organiser.cookie), context)).status).toBe(409);
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(replacement.booking.id);
    expect((await recover(request(recoveryPath, "POST", { dates: freshDates, revision: 1 }, other.cookie), context)).status).toBe(409);
    expect((await recover(request(recoveryPath, "POST", { dates: [freshDates[0], freshDates[0]], revision: 1 }, organiser.cookie), context)).status).toBe(409);
    expect((await recover(request(recoveryPath, "POST", { dates: [addDays(todayISO(), -1), freshDates[1]], revision: 1 }, organiser.cookie), context)).status).toBe(409);
    expect((await recover(request(recoveryPath, "POST", { dates: freshDates, revision: 1, option: 0 }, organiser.cookie), context)).status).toBe(400);
    expect(await recoverGroupPlan(id, organiser.id, freshDates, 1, [])).toBe(false);
    expect((await recover(request(recoveryPath, "POST", { dates: freshDates, revision: 1 }, organiser.cookie), context)).status).toBe(200);
    const repoll = (await groupPlan(id, null))!;
    expect(repoll).toMatchObject({ id, linked: false, selected: null, revision: 2, pollRevision: 2, closed: false, voted: null });
    expect(repoll.options.map(o => o.date)).toEqual(freshDates);
    expect(repoll.options.map(o => o.votes)).toEqual([0, 0]);
    expect(publicPlan.options.map(o => o.votes)).toEqual([1, 0]);
    expect((await groupPlan(id, null, originalVoter.value))?.voted).toBeNull();
    expect(await getDb().prepare("SELECT dates, vote_totals FROM group_plan_poll_history WHERE plan_id = ? AND poll_revision = 0").get(id))
      .toEqual({ dates: JSON.stringify(values.dates), vote_totals: JSON.stringify(publicPlan.options.map(o => o.votes)) });
    // A fresh poll keeps the plan until the end of the day after its new last date, never shorter than it was.
    const { expires_at: renewed } = await getDb().prepare("SELECT expires_at FROM group_plans WHERE id = ?").get(id) as { expires_at: string | Date };
    expect(new Date(renewed).getTime()).toBeGreaterThanOrEqual(new Date((expiry as { expires_at: string | Date }).expires_at).getTime());
    const pollPath = `/api/plans/${id}`;
    expect((await vote(request(pollPath, "POST", { option: 0 }), context)).status).toBe(409);
    expect((await vote(request(pollPath, "POST", { option: 0, revision: 1 }), context)).status).toBe(409);
    expect((await close(request(pollPath, "PATCH", { option: 0, revision: 1 }, organiser.cookie), context)).status).toBe(404);
    expect((await vote(request(pollPath, "POST", { option: 1, revision: 2 }, `${originalVoter.name}=${originalVoter.value}`), context)).status).toBe(200);
    expect((await groupPlan(id, null, originalVoter.value))?.voted).toBe(1);
    expect((await close(request(pollPath, "PATCH", { option: 1, revision: 2 }, organiser.cookie), context)).status).toBe(200);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([0, 1]);
    await getDb().prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 day' WHERE id = ?").run(id);
    await pruneGroupPlans();
    expect(await getDb().prepare("SELECT plan_id FROM group_plan_poll_history WHERE plan_id = ?").get(id)).toBeUndefined();
  });
  it("publishes only an explicitly opted-in live friends' split for the current recovery revision", async () => {
    const organiser = await user(0);
    const venue = await createVenue({ name: "Group payment arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Payment court", sport: "badminton", offPeakRate: 40, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const settings = await savePaymentSettings(venue.venue.id, {
      provider: "billplz", apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "signature-key-123456789", sandbox: true, enabled: true,
    });
    if (!settings.ok) throw new Error(settings.error);
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}/payment-share`;
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    const choice = { venueId: venue.venue.id, courtId: court.court.id, startMin: 1080 };
    expect(await proposeGroupCourt(id, organiser.id, choice)).toBe(true);
    const made = await createBooking({ courtId: court.court.id, date: values.dates[0], start: 1080, minutes: 60,
      name: "Group organiser", phone: "0175550000", email: "group-planner-0@example.my", userId: organiser.id });
    if (!made.ok) throw new Error(JSON.stringify(made));
    const booking = made.booking;
    // Arrange a standing linked booking, then model its unpaid, non-held state.
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid', hold_until = NULL WHERE id = ?").run(booking.id);
    expect(await linkGroupBooking(id, organiser.id)).toBe(true);
    await getDb().prepare("UPDATE bookings SET payment_status = 'unpaid' WHERE id = ?").run(booking.id);
    const publicPlan = (await groupPlan(id, null))!;
    const ownerPlan = (await groupPlan(id, organiser.id))!;
    const enable = { enabled: true, revision: 0 };
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    expect((await togglePayShare(request(path, "POST", enable), context)).status).toBe(401);
    expect((await togglePayShare(request(path, "POST", enable, organiser.cookie), context)).status).toBe(409);
    const split = await splitBooking(booking.code, booking.phone, 4);
    if (!split.ok) throw new Error(split.error);
    expect(await groupPlanPaymentShare(publicPlan)).toEqual({ published: false, canEnable: false, canDisable: false });
    expect(await groupPlanPaymentShare(ownerPlan)).toEqual({ published: false, canEnable: true, canDisable: false });
    expect(await setGroupPlanPaymentShare(id, organiser.id + 100000, 0, true)).toBe(false);
    expect(await setGroupPlanPaymentShare(id, organiser.id, 0, true, [])).toBe(false);
    expect(await setGroupPlanPaymentShare(id, organiser.id, 1, true)).toBe(false);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    expect((await togglePayShare(request(path, "POST", enable, organiser.cookie), context)).status).toBe(200);
    const view = await groupPlanPaymentShare(publicPlan);
    expect(view).toEqual({ published: true, canEnable: false, canDisable: false });
    for (const secret of [booking.code, booking.phone, split.split.token]) expect(JSON.stringify(view)).not.toContain(secret);
    expect(await groupPlanPaymentSharePath(publicPlan, [])).toBeNull();
    const link = await payShare(request(path, "GET"), context);
    expect(link.status).toBe(303);
    expect(link.headers.get("location")).toBe(`/split/${split.split.token}`);
    expect(link.headers.get("cache-control")).toContain("no-store");
    expect(link.headers.get("referrer-policy")).toBe("no-referrer");
    expect((await togglePayShare(request(path, "POST", { enabled: false, revision: 0 }, organiser.cookie), context)).status).toBe(200);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    expect((await togglePayShare(request(path, "POST", enable, organiser.cookie), context)).status).toBe(200);
    await closeSplit(split.split.id);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    const newSplit = await splitBooking(booking.code, booking.phone, 3);
    if (!newSplit.ok) throw new Error(newSplit.error);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    expect((await togglePayShare(request(path, "POST", enable, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlanPaymentSharePath(publicPlan)).toBe(`/split/${newSplit.split.token}`);
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(booking.id);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    await getDb().prepare("UPDATE bookings SET payment_status = 'unpaid', status = 'cancelled' WHERE id = ?").run(booking.id);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
    expect(await recoverGroupPlan(id, organiser.id, 1, 0)).toBe(true);
    expect(await getDb().prepare("SELECT plan_id FROM group_plan_payment_shares WHERE plan_id = ?").get(id)).toBeUndefined();
    expect(await setGroupPlanPaymentShare(id, organiser.id, 0, true)).toBe(false);
    expect((await payShare(request(path, "GET"), context)).status).toBe(404);
  });

  it("emails only consenting verified followers about current plan changes, once per observed state", async () => {
    const organiser = await user(10);
    const friend = await user(11);
    const db = getDb();
    await db.prepare("UPDATE users SET email_confirmed_at = NULL WHERE id = ?").run(friend.id);
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}/follow`;
    expect(await planFollowStatus(id, null)).toBe("signedOut");
    expect((await follow(request(path, "POST", { on: true }), context)).status).toBe(401);
    expect((await follow(request(path, "POST", { on: "yes" }, friend.cookie), context)).status).toBe(400);
    expect(await planFollowStatus(id, friend.id)).toBe("unverified");
    expect((await follow(request(path, "POST", { on: true }, friend.cookie), context)).status).toBe(409);
    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    expect(await planFollowStatus(id, friend.id)).toBe("off");
    expect((await follow(request(path, "POST", { on: true }, friend.cookie), context)).status).toBe(200);
    expect(await setPlanFollow(id, friend.id, true)).toBe(true);
    expect(await planFollowStatus(id, friend.id)).toBe("on");
    expect((await followedPlans(friend.id)).map(p => p.id)).toEqual([id]);
    expect(await followedPlans(organiser.id)).toEqual([]);
    expect(await queueGroupPlanNotices()).toBe(0);
    expect((await vote(request(`/api/plans/${id}`, "POST", { option: 0 }), context)).status).toBe(200);
    expect(await queueGroupPlanNotices()).toBe(0); // ballot counts are not a change notice
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    expect(await queueGroupPlanNotices()).toBe(1);
    expect(await queueGroupPlanNotices()).toBe(0);
    const email = "group-planner-11@example.my";
    const notices = () => db.prepare("SELECT dedupe_key, recipient, body FROM messages WHERE recipient = ? AND dedupe_key LIKE 'groupplan-notice:%' ORDER BY id").all(email) as Promise<{ dedupe_key: string; recipient: string; body: string }[]>;
    const first = (await notices())[0];
    expect(first.body).toContain("/my-plans");
    expect(first.body).not.toContain(id);
    expect(first.dedupe_key).not.toContain(id);
    expect(await groupPlanNoticeStillAllowed(first.dedupe_key, email)).toBe(true);
    expect(await groupPlanNoticeStillAllowed(first.dedupe_key, "other@example.my")).toBe(false);
    const venue = await createVenue({ name: "Followed arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Followed court", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const choice = { venueId: venue.venue.id, courtId: court.court.id, startMin: 1080 };
    expect(await proposeGroupCourt(id, organiser.id, choice)).toBe(true);
    expect(await queueGroupPlanNotices()).toBe(0);
    const made = await createBooking({ courtId: court.court.id, date: values.dates[0], start: 1080, minutes: 60,
      name: "Organiser 10", phone: "0175550010", email: "group-planner-10@example.my", userId: organiser.id });
    if (!made.ok) throw new Error(JSON.stringify(made));
    await db.prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(made.booking.id);
    expect(await linkGroupBooking(id, organiser.id)).toBe(true);
    expect(await queueGroupPlanNotices()).toBe(1);
    expect(await groupPlanNoticeStillAllowed(first.dedupe_key, email)).toBe(false);
    await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(made.booking.id);
    expect(await queueGroupPlanNotices()).toBe(1);
    expect(await recoverGroupPlan(id, organiser.id, [addDays(todayISO(), 4), addDays(todayISO(), 5)], 0)).toBe(true);
    expect(await queueGroupPlanNotices()).toBe(1);
    const latest = (await notices()).at(-1)!;
    expect(await groupPlanNoticeStillAllowed(latest.dedupe_key, email)).toBe(true);
    expect(await setPlanFollow(id, organiser.id, false)).toBe(true);
    expect(await groupPlanNoticeStillAllowed(latest.dedupe_key, email)).toBe(true);
    expect((await follow(request(path, "POST", { on: false }, friend.cookie), context)).status).toBe(200);
    expect(await groupPlanNoticeStillAllowed(latest.dedupe_key, email)).toBe(false);
    expect(await followedPlans(friend.id)).toEqual([]);
    expect(await setPlanFollow(id, friend.id, true)).toBe(true);
    expect(await queueGroupPlanNotices()).toBe(0);
    expect(await groupPlanNoticeStillAllowed(latest.dedupe_key, email)).toBe(false);
    await db.prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 day' WHERE id = ?").run(id);
    await pruneGroupPlans();
    expect(await db.prepare("SELECT id FROM group_plan_followers WHERE plan_id = ?").get(id)).toBeUndefined();
  });

  it("exports a timezone-correct calendar without a raw link or injected calendar fields", () => {
    const details = { date: "2027-01-10", timeZone: "Asia/Kuala_Lumpur", venueName: "Arena, PJ",
      courtName: "Court; A", venueAddress: "Street\rATTENDEE:someone@example.com", startMin: 1080, endMin: 1140 };
    const id = "a".repeat(36);
    const file = groupPlanIcs(id, details, new Date("2027-01-01T00:00:00Z"));
    expect(file).toContain("DTSTART:20270110T100000Z");
    expect(file).toContain("DTEND:20270110T110000Z");
    expect(file).toContain("DTSTAMP:20270101T000000Z");
    expect(file).not.toContain("\r\nATTENDEE:");
    expect(file).not.toContain(id);
    expect(file.split("\r\n").every(line => Buffer.byteLength(line) <= 75)).toBe(true);
    const url = new URL(groupPlanGoogleCalendar(details));
    expect(url.searchParams.get("dates")).toBe("20270110T100000Z/20270110T110000Z");
    expect(url.searchParams.has("details")).toBe(false);
  });

  it("keeps a plan until the end of the day after its last date (D9), and no longer", async () => {
    // The install's day (Kuala Lumpur, UTC+8): the link works on the day played and all the next day, then ends.
    expect(planExpiry(["2027-01-02", "2027-01-03"]).toISOString()).toBe("2027-01-04T16:00:00.000Z");
    expect(planExpiry(["2027-02-05", "2027-02-01"]).toISOString()).toBe("2027-02-06T16:00:00.000Z");
    const organiser = await user(12);
    const later = [addDays(todayISO(), 30), addDays(todayISO(), 31)];
    const created = await create(request("/api/plans", "POST", { ...input(), dates: later }, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const { expires_at } = await getDb().prepare("SELECT expires_at FROM group_plans WHERE id = ?").get(id) as { expires_at: string | Date };
    expect(new Date(expires_at).getTime()).toBeGreaterThan(new Date(addDays(todayISO(), 32) + "T00:00:00Z").getTime());
    const voted = await vote(request(`/api/plans/${id}`, "POST", { option: 0 }), { params: Promise.resolve({ id }) });
    expect(voted.cookies.get(PLAN_VOTER_COOKIE)!.maxAge).toBeGreaterThan(90 * 86400);
    expect((await ownedPlans(organiser.id)).map(p => p.id)).toEqual([id]);
    expect(await ownedPlans((await user(13)).id)).toEqual([]);
  });

  it("lets the organiser give a date to a poll closed without one, then never change it", async () => {
    const organiser = await user(14);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}`;
    expect((await close(request(path, "PATCH", undefined, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlan(id, null)).toMatchObject({ closed: true, selected: null });
    expect((await close(request(path, "PATCH", { option: null }, organiser.cookie), context)).status).toBe(200);
    expect((await close(request(path, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlan(id, null)).toMatchObject({ closed: true, selected: 1 });
    expect((await close(request(path, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(404);
    expect((await close(request(path, "PATCH", { option: null }, organiser.cookie), context)).status).toBe(404);
    expect((await groupPlan(id, null))?.selected).toBe(1);
  });

  it("takes a limited number of ballots per plan, and lets those who voted change their vote", async () => {
    const organiser = await user(15);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const first = await vote(request(`/api/plans/${id}`, "POST", { option: 0 }), context);
    expect(first.status).toBe(200);
    const voter = first.cookies.get(PLAN_VOTER_COOKIE)!;
    for (let i = 1; i < MAX_PLAN_BALLOTS; i++)
      await getDb().prepare("INSERT INTO group_plan_votes (plan_id, voter_key, option_index) VALUES (?, ?, 0)").run(id, `stuffed-${i}`);
    expect((await vote(request(`/api/plans/${id}`, "POST", { option: 1 }), context)).status).toBe(409);
    expect((await vote(request(`/api/plans/${id}`, "POST", { option: 1 }, `${voter.name}=${voter.value}`), context)).status).toBe(200);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([MAX_PLAN_BALLOTS - 1, 1]);
  });

  it("shares a booking the organiser made without a proposal, follows a venue's move through a same-link restart, and refuses ambiguity", async () => {
    const organiser = await user(16);
    const venue = await createVenue({ name: "Booked-first arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court C", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    const second = await createCourt({ venueId: venue.venue.id, name: "Court E", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!second.ok) throw new Error("court");
    const book = async (start: number, minutes = 60, courtId = court.court.id) => {
      const made = await createBooking({ courtId, date: values.dates[0], start, minutes,
        name: "Organiser 16", phone: "0175550016", email: "group-planner-16@example.my", userId: organiser.id });
      if (!made.ok) throw new Error(JSON.stringify(made));
      await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(made.booking.id);
      return made.booking;
    };
    // Outside the plan's hours, or another length: not this plan's session.
    const early = await book(12 * 60);
    const long = await book(20 * 60, 120);
    expect((await shareBooking(request(`/api/plans/${id}/booking`, "POST", {}, organiser.cookie), context)).status).toBe(409);
    const booking = await book(18 * 60);
    expect(await linkGroupBooking(id, organiser.id, [])).toBe(false);
    expect((await shareBooking(request(`/api/plans/${id}/booking`, "POST", {}, organiser.cookie), context)).status).toBe(200);
    const shared = await groupCourtProposal((await groupPlan(id, null))!);
    expect(shared).toMatchObject({ venueName: "Booked-first arena", courtName: "Court C", startMin: 1080, state: "confirmed" });
    expect(await getDb().prepare("SELECT linked_booking_id FROM group_plans WHERE id = ?").get(id)).toEqual({ linked_booking_id: booking.id });

    // The venue moves it an hour later: no longer what the group was told, so the organiser may restart on the same link.
    await getDb().prepare("UPDATE bookings SET start_min = 1140, end_min = 1200 WHERE id = ?").run(booking.id);
    expect((await groupCourtProposal((await groupPlan(id, null))!))?.state).toBe("unavailable");
    expect(await recoverGroupPlan(id, organiser.id, 0, 0)).toBe(true);
    expect(await linkGroupBooking(id, organiser.id, undefined, 1)).toBe(true);
    expect((await groupCourtProposal((await groupPlan(id, null))!))).toMatchObject({ startMin: 1140, state: "confirmed" });
    // Still standing as shared: no restart.
    expect(await recoverGroupPlan(id, organiser.id, 0, 1)).toBe(false);
    for (const b of [early, long]) await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);

    // Two of the organiser's bookings that day in the plan's hours: which one is ambiguous, so neither is shared.
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(booking.id);
    expect(await recoverGroupPlan(id, organiser.id, 0, 1)).toBe(true);
    await book(18 * 60, 60, second.court.id);
    await book(20 * 60, 60, second.court.id);
    expect(await linkGroupBooking(id, organiser.id, undefined, 2)).toBe(false);
    expect((await groupPlan(id, null))?.linked).toBe(false);
  });

  it("keeps a plan restarted with later dates until the day after its new last date", async () => {
    const organiser = await user(17);
    const venue = await createVenue({ name: "Fresh dates arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court D", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const values = input();
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    const id = (await created.json()).path.split("/").at(-1) as string;
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), { params: Promise.resolve({ id }) })).status).toBe(200);
    const made = await createBooking({ courtId: court.court.id, date: values.dates[0], start: 1080, minutes: 60,
      name: "Organiser 17", phone: "0175550017", email: "group-planner-17@example.my", userId: organiser.id });
    if (!made.ok) throw new Error(JSON.stringify(made));
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(made.booking.id);
    expect(await linkGroupBooking(id, organiser.id)).toBe(true);
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(made.booking.id);
    const later = [addDays(todayISO(), 40), addDays(todayISO(), 41)];
    expect(await recoverGroupPlan(id, organiser.id, later, 0)).toBe(true);
    const { expires_at } = await getDb().prepare("SELECT expires_at FROM group_plans WHERE id = ?").get(id) as { expires_at: string | Date };
    expect(new Date(expires_at).getTime()).toBeGreaterThan(new Date(addDays(todayISO(), 42) + "T00:00:00Z").getTime());
  });

  it("never refuses stopping the emails or taking the pay link off by a rate limit; only turning them on is counted", async () => {
    const organiser = await user(18);
    const friend = await user(19);
    await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const followPath = `/api/plans/${id}/follow`;
    for (let i = 0; i < 10; i++) expect((await follow(request(followPath, "POST", { on: true }, friend.cookie), context)).status).toBe(200);
    expect((await follow(request(followPath, "POST", { on: true }, friend.cookie), context)).status).toBe(429);
    for (let i = 0; i < 12; i++) expect((await follow(request(followPath, "POST", { on: false }, friend.cookie), context)).status).toBe(200);
    expect(await planFollowStatus(id, friend.id)).toBe("off");

    const sharePath = `/api/plans/${id}/payment-share`;
    for (let i = 0; i < 10; i++) expect((await togglePayShare(request(sharePath, "POST", { enabled: true, revision: 0 }, organiser.cookie), context)).status).toBe(409);
    expect((await togglePayShare(request(sharePath, "POST", { enabled: true, revision: 0 }, organiser.cookie), context)).status).toBe(429);
    for (let i = 0; i < 12; i++) expect((await togglePayShare(request(sharePath, "POST", { enabled: false, revision: 0 }, organiser.cookie), context)).status).toBe(200);
  });

  it("gives the account its plans, follows and saved requests in its export without any link's secret, and closing the account removes them", async () => {
    const organiser = await user(20);
    const friend = await user(21);
    const db = getDb();
    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    const id = (await (await create(request("/api/plans", "POST", input(), organiser.cookie))).json()).path.split("/").at(-1) as string;
    const theirs = (await (await create(request("/api/plans", "POST", input(), friend.cookie))).json()).path.split("/").at(-1) as string;
    expect((await follow(request(`/api/plans/${id}/follow`, "POST", { on: true }, friend.cookie), { params: Promise.resolve({ id }) })).status).toBe(200);
    const intent = await savePlayIntent(friend.id, { sport: "badminton", area: "Petaling Jaya", date: addDays(todayISO(), 2), fromHour: 18, toHour: 20, minutes: 60, people: 2, maxShare: null });
    expect(intent).toBeTruthy();
    const out = (await exportCustomerData(friend.id))!;
    expect(out.groupPlans).toHaveLength(1);
    expect(out.groupPlanFollows).toHaveLength(1);
    expect(out.playIntents).toHaveLength(1);
    const file = JSON.stringify(out);
    for (const secret of [id, theirs, intent!]) expect(file).not.toContain(secret);
    expect((await eraseCustomer(friend.id)).ok).toBe(true);
    expect(await db.prepare("SELECT 1 FROM group_plans WHERE owner_id = ?").get(friend.id)).toBeUndefined();
    expect(await db.prepare("SELECT 1 FROM group_plan_followers WHERE user_id = ?").get(friend.id)).toBeUndefined();
    expect(await db.prepare("SELECT 1 FROM play_intents WHERE user_id = ?").get(friend.id)).toBeUndefined();
    // The organiser's plan stands; only the follower left it.
    expect(await groupPlan(id, organiser.id)).not.toBeNull();
  });

  it("verified voting: one ballot per account with a confirmed email, the same on every session, refused to others", async () => {
    const organiser = await user(22);
    const friend = await user(23);
    const db = getDb();
    await db.prepare("UPDATE users SET email_confirmed_at = NULL WHERE id = ?").run(friend.id);
    const id = (await (await create(request("/api/plans", "POST", input(), organiser.cookie))).json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const votingPath = `/api/plans/${id}/voting`;
    expect((await groupPlan(id, null))?.voting).toBe("casual");
    expect((await setVoting(request(votingPath, "POST", { mode: "verified", revision: 0 }), context)).status).toBe(401);
    expect((await setVoting(request(votingPath, "POST", { mode: "everyone", revision: 0 }, organiser.cookie), context)).status).toBe(400);
    expect((await setVoting(request(votingPath, "POST", { mode: "verified", revision: 0 }, friend.cookie), context)).status).toBe(409);
    expect((await setVoting(request(votingPath, "POST", { mode: "verified", revision: 1 }, organiser.cookie), context)).status).toBe(409);
    expect((await setVoting(request(votingPath, "POST", { mode: "verified", revision: 0 }, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlan(id, null)).toMatchObject({ voting: "verified", canVote: "signIn" });
    expect((await groupPlan(id, friend.id))?.canVote).toBe("confirmEmail");

    const path = `/api/plans/${id}`;
    // Signed out, even with a browser that voted elsewhere: refused, and no ballot.
    expect((await vote(request(path, "POST", { option: 0 }, `${PLAN_VOTER_COOKIE}=${"b".repeat(36)}`), context)).status).toBe(401);
    expect((await vote(request(path, "POST", { option: 0 }, friend.cookie), context)).status).toBe(403);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([0, 0]);

    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    expect((await groupPlan(id, friend.id))?.canVote).toBe("yes");
    const first = await vote(request(path, "POST", { option: 0 }, friend.cookie), context);
    expect(first.status).toBe(200);
    expect(first.cookies.get(PLAN_VOTER_COOKIE)).toBeUndefined();
    // The same account on another device (a second session, another browser): the same ballot, changed, not a second one.
    const other = await createSession(friend.id);
    const otherDevice = `${SESSION_COOKIE}=${other.token}; ${PLAN_VOTER_COOKIE}=${"c".repeat(36)}`;
    expect((await vote(request(path, "POST", { option: 1 }, otherDevice), context)).status).toBe(200);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([0, 1]);
    expect((await groupPlan(id, friend.id))?.voted).toBe(1);
    expect((await groupPlan(id, friend.id, "c".repeat(36)))?.voted).toBe(1);
    expect((await groupPlan(id, organiser.id))?.voted).toBeNull();
    expect(await db.prepare("SELECT user_id FROM group_plan_votes WHERE plan_id = ?").all(id)).toEqual([{ user_id: friend.id }]);

    // Once anybody has voted, the mode stays: nothing cast under one mode is counted under the other.
    expect(await setPlanVoting(id, organiser.id, "casual", 0)).toBe(false);
    expect((await setVoting(request(votingPath, "POST", { mode: "casual", revision: 0 }, organiser.cookie), context)).status).toBe(409);
    expect(await setPlanVoting(id, organiser.id, "verified", 0)).toBe(true);
    expect((await groupPlan(id, null))?.voting).toBe("verified");

    // The account's export has its ballot without the plan's link; closing the account takes the ballot away.
    const out = (await exportCustomerData(friend.id))!;
    expect(out.groupPlanBallots).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain(id);
    expect((await eraseCustomer(friend.id)).ok).toBe(true);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([0, 0]);
  });

  it("casual voting is unchanged: a browser's ballot, even from a signed-in account, and the mode stays once it has one", async () => {
    const organiser = await user(24);
    const id = (await (await create(request("/api/plans", "POST", input(), organiser.cookie))).json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    // With no ballot yet the organiser may go back and forth.
    expect(await setPlanVoting(id, organiser.id, "verified", 0)).toBe(true);
    expect(await setPlanVoting(id, organiser.id, "casual", 0)).toBe(true);
    const voted = await vote(request(`/api/plans/${id}`, "POST", { option: 0 }, organiser.cookie), context);
    expect(voted.status).toBe(200);
    const browser = voted.cookies.get(PLAN_VOTER_COOKIE)!;
    expect(browser.httpOnly).toBe(true);
    expect(await getDb().prepare("SELECT user_id FROM group_plan_votes WHERE plan_id = ?").all(id)).toEqual([{ user_id: null }]);
    expect((await groupPlan(id, organiser.id, browser.value))?.voted).toBe(0);
    expect((await groupPlan(id, organiser.id))?.voted).toBeNull();
    expect((await groupPlan(id, null))?.canVote).toBe("yes");
    expect(await setPlanVoting(id, organiser.id, "verified", 0)).toBe(false);
    expect((await groupPlan(id, null))?.options.map(o => o.votes)).toEqual([1, 0]);
    // A closed poll's mode is settled too.
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    expect(await setPlanVoting(id, organiser.id, "casual", 0)).toBe(false);
  });

  it("tells the organiser when their booking is ready to show, and only them", async () => {
    const organiser = await user(25);
    const venue = await createVenue({ name: "Ready arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court R", sport: "badminton", offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const values = input();
    const id = (await (await create(request("/api/plans", "POST", values, organiser.cookie))).json()).path.split("/").at(-1) as string;
    expect(await groupBookingReady((await groupPlan(id, organiser.id))!, organiser.id)).toBe(false);
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect(await groupBookingReady((await groupPlan(id, organiser.id))!, organiser.id)).toBe(false);
    const made = await createBooking({ courtId: court.court.id, date: values.dates[0], start: 1080, minutes: 60,
      name: "Organiser 25", phone: "0175550025", email: "group-planner-25@example.my", userId: organiser.id });
    if (!made.ok) throw new Error(JSON.stringify(made));
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(made.booking.id);
    expect(await groupBookingReady((await groupPlan(id, organiser.id))!, organiser.id)).toBe(true);
    expect(await groupBookingReady((await groupPlan(id, null))!, organiser.id)).toBe(false);
    expect(await groupBookingReady((await groupPlan(id, organiser.id))!, organiser.id, [])).toBe(false);
    expect(await linkGroupBooking(id, organiser.id)).toBe(true);
    expect(await groupBookingReady((await groupPlan(id, organiser.id))!, organiser.id)).toBe(false);
  });

  it("D9 retention: once a plan ends it stops opening, and the next pass deletes it with its ballots, followers and their notice emails", async () => {
    const organiser = await user(26);
    const friend = await user(27);
    const db = getDb();
    await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(friend.id);
    const id = (await (await create(request("/api/plans", "POST", input(), organiser.cookie))).json()).path.split("/").at(-1) as string;
    const keep = (await (await create(request("/api/plans", "POST", input(), organiser.cookie))).json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    expect((await vote(request(`/api/plans/${id}`, "POST", { option: 1 }), context)).status).toBe(200);
    expect((await vote(request(`/api/plans/${keep}`, "POST", { option: 1 }), { params: Promise.resolve({ id: keep }) })).status).toBe(200);
    expect(await setPlanFollow(id, friend.id, true)).toBe(true);
    expect(await setPlanFollow(keep, friend.id, true)).toBe(true);
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect((await close(request(`/api/plans/${keep}`, "PATCH", { option: 1 }, organiser.cookie), { params: Promise.resolve({ id: keep }) })).status).toBe(200);
    expect(await queueGroupPlanNotices()).toBe(2);
    const notices = async () => (await db.prepare("SELECT f.plan_id FROM messages m JOIN group_plan_followers f ON m.dedupe_key LIKE 'groupplan-notice:' || f.id || ':%' WHERE f.user_id = ?").all(friend.id) as { plan_id: string }[]).map(r => r.plan_id).sort();
    expect(await notices()).toEqual([id, keep].sort());
    const allNotices = async () => (await db.prepare("SELECT dedupe_key FROM messages WHERE recipient = 'group-planner-27@example.my'").all() as { dedupe_key: string }[]).length;
    expect(await allNotices()).toBe(2);
    const ended = await db.prepare("SELECT dedupe_key FROM messages m JOIN group_plan_followers f ON m.dedupe_key LIKE 'groupplan-notice:' || f.id || ':%' WHERE f.plan_id = ?").get(id) as { dedupe_key: string };

    await db.prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 minute' WHERE id = ?").run(id);
    expect(await groupPlan(id, null)).toBeNull();
    expect(await groupPlanNoticeStillAllowed(ended.dedupe_key, "group-planner-27@example.my")).toBe(false);
    expect((await followedPlans(friend.id)).map(p => p.id)).toEqual([keep]);
    await pruneGroupPlans();
    for (const table of ["group_plans WHERE id", "group_plan_votes WHERE plan_id", "group_plan_followers WHERE plan_id", "group_plan_poll_history WHERE plan_id", "group_plan_payment_shares WHERE plan_id"])
      expect(await db.prepare(`SELECT 1 FROM ${table} = ?`).get(id)).toBeUndefined();
    expect(await db.prepare("SELECT 1 FROM messages WHERE dedupe_key = ?").get(ended.dedupe_key)).toBeUndefined();
    // The plan still running, its ballot, follower and email are untouched.
    expect(await allNotices()).toBe(1);
    expect(await notices()).toEqual([keep]);
    expect((await groupPlan(keep, null))?.options.map(o => o.votes)).toEqual([0, 1]);
  });

  it("Save My Game: a replacement booking keeps the plan's calendar identity and never mixes its payments with the original's", async () => {
    const organiser = await user(28);
    const venue = await createVenue({ name: "Replacement arena", area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court S", sport: "badminton", offPeakRate: 40, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const settings = await savePaymentSettings(venue.venue.id, {
      provider: "billplz", apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "signature-key-123456789", sandbox: true, enabled: true,
    });
    if (!settings.ok) throw new Error(settings.error);
    const db = getDb();
    const values = input();
    const id = (await (await create(request("/api/plans", "POST", values, organiser.cookie))).json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const book = async (date: string) => {
      const made = await createBooking({ courtId: court.court.id, date, start: 1080, minutes: 60,
        name: "Group organiser", phone: "0175550028", email: "group-planner-28@example.my", userId: organiser.id });
      if (!made.ok) throw new Error(JSON.stringify(made));
      await db.prepare("UPDATE bookings SET payment_status = 'paid', hold_until = NULL WHERE id = ?").run(made.booking.id);
      return made.booking;
    };
    const ics = async () => {
      const res = await calendar(request(`/api/plans/${id}/calendar`, "GET"), context);
      return res.status === 200 ? await res.text() : null;
    };
    const line = (file: string, name: string) => file.split("\r\n").find(l => l.startsWith(name + ":"));

    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(200);
    const original = await book(values.dates[0]);
    expect(await linkGroupBooking(id, organiser.id)).toBe(true);
    // Unpaid without a hold (paid at the venue), so its cost can be split.
    await db.prepare("UPDATE bookings SET payment_status = 'unpaid' WHERE id = ?").run(original.id);
    const originalSplit = await splitBooking(original.code, original.phone, 4);
    if (!originalSplit.ok) throw new Error(originalSplit.error);
    expect(await setGroupPlanPaymentShare(id, organiser.id, 0, true)).toBe(true);
    expect((await payShare(request(`/api/plans/${id}/payment-share`, "GET"), context)).headers.get("location")).toBe(`/split/${originalSplit.split.token}`);
    const first = (await ics())!;
    expect(line(first, "SEQUENCE")).toBe("SEQUENCE:0");
    expect(line(first, "STATUS")).toBe("STATUS:CONFIRMED");
    expect(line(first, "DTSTART")).toBe(`DTSTART:${values.dates[0].replace(/-/g, "")}T100000Z`);

    // The venue cancels: nothing about the old session is offered any more.
    await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(original.id);
    expect(await ics()).toBeNull();
    expect((await payShare(request(`/api/plans/${id}/payment-share`, "GET"), context)).status).toBe(404);
    expect(await recoverGroupPlan(id, organiser.id, 1, 0)).toBe(true);

    const replacement = await book(values.dates[1]);
    expect(await linkGroupBooking(id, organiser.id, undefined, 1)).toBe(true);
    await db.prepare("UPDATE bookings SET payment_status = 'unpaid' WHERE id = ?").run(replacement.id);
    // Same plan, same calendar identity, a higher sequence and the new time: a re-import replaces the old entry.
    const second = (await ics())!;
    expect(line(second, "UID")).toBe(line(first, "UID"));
    expect(line(second, "SEQUENCE")).toBe("SEQUENCE:1");
    expect(line(second, "DTSTART")).toBe(`DTSTART:${values.dates[1].replace(/-/g, "")}T100000Z`);
    for (const secret of [original.code, replacement.code, id]) expect(second).not.toContain(secret);

    // Payments: the original's consent did not carry over, and its split is never what the plan links to.
    const ownerView = (await groupPlan(id, organiser.id))!;
    expect((await payShare(request(`/api/plans/${id}/payment-share`, "GET"), context)).status).toBe(404);
    expect(await groupPlanPaymentShare(ownerView)).toEqual({ published: false, canEnable: false, canDisable: false });
    const replacementSplit = await splitBooking(replacement.code, replacement.phone, 3);
    if (!replacementSplit.ok) throw new Error(replacementSplit.error);
    expect(await groupPlanPaymentShare(ownerView)).toEqual({ published: false, canEnable: true, canDisable: false });
    expect(await setGroupPlanPaymentShare(id, organiser.id, 0, true)).toBe(false);
    expect(await setGroupPlanPaymentShare(id, organiser.id, 1, true)).toBe(true);
    const link = (await payShare(request(`/api/plans/${id}/payment-share`, "GET"), context)).headers.get("location");
    expect(link).toBe(`/split/${replacementSplit.split.token}`);
    expect(link).not.toContain(originalSplit.split.token);
    // The organiser's booking handoff is the replacement; the original, its split and its refund stay its own.
    expect((await payment(request(`/api/plans/${id}/payment`, "GET", undefined, organiser.cookie), context)).headers.get("location"))
      .toBe(`/my-booking?code=${encodeURIComponent(replacement.code)}`);
    expect(await db.prepare("SELECT status FROM bookings WHERE id = ?").get(original.id)).toEqual({ status: "cancelled" });
    expect((await splitFor(original.id))?.token).toBe(originalSplit.split.token);
  });
});
