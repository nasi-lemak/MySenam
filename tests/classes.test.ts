import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import {
  cancelClassSession,
  createBooking,
  createClassSessions,
  createPromoCode,
  enrolPeople,
  promoById,
  createCourt,
  enrolInClass,
  getAvailability,
  getClass,
  getClassRoster,
  listClasses,
  listVenues,
  searchAvailability,
} from "../src/lib/store";
import { authenticateAdmin, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { addDays, todayISO } from "../src/lib/time";

const futureDate = (offset: number) => addDays(todayISO(), offset);

async function studio(capacity: number, name: string) {
  const created = await createCourt({
    venueId: (await listVenues())[0].id,
    name,
    sport: "gym",
    offPeakRate: 5,
    peakRate: 8,
    capacity,
  });
  if (!created.ok) throw new Error("studio not created");
  return created.court;
}

async function schedule(courtId: number, overrides: Partial<Parameters<typeof createClassSessions>[0]> = {}) {
  return await createClassSessions({
    courtId,
    name: "Yoga Flow",
    instructor: "Mei Ling",
    date: futureDate(3),
    startHour: 19,
    endHour: 20,
    capacity: 3,
    price: 25,
    ...overrides,
  });
}

describe("scheduling classes", () => {
  it("creates a session that shows up in the listing", async () => {
    const court = await studio(10, "Studio A");
    const result = await schedule(court.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const session = result.classes[0];
    expect(session).toMatchObject({
      name: "Yoga Flow",
      instructor: "Mei Ling",
      capacity: 3,
      price: 25,
      enrolled: 0,
      status: "scheduled",
    });
    expect(result.seriesCode).toBeNull();
    expect((await listClasses({ venueId: court.venueId })).some((c) => c.id === session.id)).toBe(true);
  });

  it("repeats weekly for a term under one series code", async () => {
    const court = await studio(10, "Studio Term");
    const result = await schedule(court.id, { weeks: 4, startHour: 7 + 1, endHour: 9 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.classes).toHaveLength(4);
    expect(result.seriesCode).toMatch(/^CL-[A-Z2-9]{6}$/);
    result.classes.forEach((c, i) => {
      expect(c.date).toBe(addDays(futureDate(3), i * 7));
      expect(c.seriesCode).toBe(result.seriesCode);
    });
  });

  it("rejects bad hours, over-capacity and a past start", async () => {
    const court = await studio(4, "Studio Limits");
    expect(await schedule(court.id, { startHour: 6, endHour: 7 })).toMatchObject({
      ok: false,
      error: expect.stringContaining("operating hours"),
    });
    expect(await schedule(court.id, { startHour: 20, endHour: 20 })).toMatchObject({ ok: false });
    expect(await schedule(court.id, { capacity: 99 })).toMatchObject({
      ok: false,
      error: expect.stringContaining("capacity of"),
    });
    expect(await schedule(court.id, { date: addDays(todayISO(), -1) })).toMatchObject({ ok: false });
    expect(await schedule(9999)).toMatchObject({ ok: false, error: "Court not found." });
  });

  it("will not schedule over existing bookings or another class", async () => {
    const court = await studio(10, "Studio Clash");
    const date = futureDate(4);
    await createBooking({ courtId: court.id, date, hours: [19], name: "Walk In", phone: "0160000001" });
    expect(await schedule(court.id, { date })).toMatchObject({
      ok: false,
      error: expect.stringContaining("already has bookings"),
    });

    const clear = futureDate(5);
    expect((await schedule(court.id, { date: clear })).ok).toBe(true);
    expect(await schedule(court.id, { date: clear })).toMatchObject({
      ok: false,
      error: expect.stringContaining("already has a class"),
    });
  });
});

describe("a class reserves its resource", () => {
  it("hides those hours from general booking and search", async () => {
    const court = await studio(10, "Studio Reserved");
    const date = futureDate(6);
    const result = await schedule(court.id, { date });
    expect(result.ok).toBe(true);

    const slot = (await getAvailability(court.venueId, date))
      .find((a) => a.court.id === court.id)!
      .slots.find((s) => s.hour === 19)!;
    expect(slot.available).toBe(false);
    expect(slot.className).toBe("Yoga Flow");

    expect(
      await createBooking({ courtId: court.id, date, hours: [19], name: "Walk In", phone: "0160000101" })
    ).toMatchObject({ ok: false, error: expect.stringContaining("reserved for a class") });

    expect(
      (await searchAvailability({ sport: "gym", date, fromHour: 19, toHour: 19 })).some(
        (r) => r.court.id === court.id
      )
    ).toBe(false);

    // the hour either side is untouched
    expect(
      (await createBooking({ courtId: court.id, date, hours: [18], name: "Walk In", phone: "0160000102" })).ok
    ).toBe(true);
  });
});

describe("enrolment", () => {
  it("takes a place, prices at the class rate and fills up", async () => {
    const court = await studio(10, "Studio Enrol");
    const date = futureDate(7);
    const result = await schedule(court.id, { date, capacity: 2 });
    if (!result.ok) return;
    const classId = result.classes[0].id;

    const first = await enrolInClass({ classId, name: "Aisyah", phone: "0160000201" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // the class price, not the court's hourly rate
    expect(first.booking.totalPrice).toBe(25);
    expect(first.booking.classId).toBe(classId);
    expect(first.booking.checkInToken).toMatch(/^[a-f0-9]{32}$/);

    expect((await enrolInClass({ classId, name: "Ben", phone: "0160000202" })).ok).toBe(true);
    expect((await getClass(classId))?.enrolled).toBe(2);

    expect(await enrolInClass({ classId, name: "Chandra", phone: "0160000203" })).toMatchObject({
      ok: false,
      error: "This class is full.",
    });
  });

  it("refuses a double enrolment from the same phone", async () => {
    const court = await studio(10, "Studio Double");
    const result = await schedule(court.id, { date: futureDate(8) });
    if (!result.ok) return;
    const classId = result.classes[0].id;

    expect((await enrolInClass({ classId, name: "Dina", phone: "0160000301" })).ok).toBe(true);
    expect(await enrolInClass({ classId, name: "Dina", phone: "0160000301" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("already enrolled"),
    });
  });

  it("refuses an unknown or cancelled class", async () => {
    expect(await enrolInClass({ classId: 99999, name: "X", phone: "0160000401" })).toMatchObject({
      ok: false,
      error: "Class not found.",
    });
  });
});

describe("cancelling a class", () => {
  it("releases every enrolment and frees the resource again", async () => {
    const court = await studio(10, "Studio Cancel");
    const date = futureDate(9);
    const result = await schedule(court.id, { date });
    if (!result.ok) return;
    const classId = result.classes[0].id;

    await enrolInClass({ classId, name: "Eve", phone: "0160000501" });
    await enrolInClass({ classId, name: "Farid", phone: "0160000502" });
    expect(await getClassRoster(classId)).toHaveLength(2);

    const cancelled = await cancelClassSession(classId);
    expect(cancelled).toMatchObject({ ok: true, released: 2 });
    expect((await getClass(classId))?.status).toBe("cancelled");
    expect((await getClassRoster(classId)).every((b) => b.status === "cancelled")).toBe(true);

    // cancelling twice is refused, and enrolling is no longer possible
    expect(await cancelClassSession(classId)).toMatchObject({ ok: false });
    expect(await enrolInClass({ classId, name: "Late", phone: "0160000503" })).toMatchObject({
      ok: false,
      error: "This class was cancelled.",
    });

    // the hour returns to general booking
    const slot = (await getAvailability(court.venueId, date))
      .find((a) => a.court.id === court.id)!
      .slots.find((s) => s.hour === 19)!;
    expect(slot.available).toBe(true);
    expect(slot.className).toBeUndefined();
    expect(
      (await createBooking({ courtId: court.id, date, hours: [19], name: "Walk In", phone: "0160000504" })).ok
    ).toBe(true);
  });
});


describe("drop-in class promotions", () => {
  it("discounts the class fee rather than the court price, and atomically refuses changed or exhausted quotes", async () => {
    const court = await studio(10, "Studio Promo");
    const made = await schedule(court.id, { date: futureDate(8), price: 25, capacity: 3 });
    if (!made.ok) throw new Error(made.error);
    const session = made.classes[0];
    await ensureBootstrapAdmin();
    const admin = await authenticateAdmin("admin@mysenam.my", "mysenam-admin");
    if (!admin) throw new Error("Test admin could not sign in");
    const promo = await createPromoCode({
      venueId: court.venueId, code: "CLASS20", description: "Class discount", kind: "percent", value: 20,
      validFrom: todayISO(), validTo: futureDate(30), maxUses: 1, adminId: admin.id,
    });
    if (!promo.ok) throw new Error(promo.error);
    const enrol = (phone: string, expectedCents: number) => enrolPeople({
      classId: session.id, name: "Class Guest", phone, people: [null],
      promotion: { code: "CLASS20", expectedCents },
    });
    expect(await enrol("0160000901", 1000)).toMatchObject({ ok: false, code: "PRICE_CHANGED" });
    expect((await getClass(session.id))?.enrolled).toBe(0);
    expect((await promoById(promo.promo.id))?.used).toBe(0);
    const booked = await enrol("0160000901", 2000);
    expect(booked).toMatchObject({ ok: true, bookings: [{ totalPrice: 20 }] });
    expect((await promoById(promo.promo.id))?.used).toBe(1);
    expect(await enrol("0160000902", 2000)).toMatchObject({ ok: false });
    expect((await getClass(session.id))?.enrolled).toBe(1);
    expect((await promoById(promo.promo.id))?.used).toBe(1);
  });
});
