import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { readScannedCode } from "../src/lib/scan-code";
import { adminCancelBooking, checkInByToken, createBooking, createCourt, createVenue } from "../src/lib/store";
import { todayISO } from "../src/lib/time";
import * as checkInRoute from "../src/app/api/admin/check-in/route";

/**
 * *Scan to check in* (ADR 0097): the desk's check-in, fed by a booking's QR code (its check-in token) or a typed code.
 * The same rules as any check-in (the venue's staff only, the window, a cancelled booking), who checked it in and how
 * kept with it and logged, and a second scan (or two at once) checking nobody in twice.
 */

let seq = 0;
let venueA: number;
let venueB: number;
let court: number;
let staff: { id: number; name: string; cookie: string };
let otherDesk: { id: number; name: string; cookie: string };

async function member(venueId: number, role: "manager" | "desk") {
  const made = await createAdmin({ name: `Scanner ${++seq}`, email: `scan${seq}@qr.test`, password: "a long enough password", venueId, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, name: made.admin.name, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}

beforeAll(async () => {
  const a = await createVenue({ name: "Scan Hall", area: "PJ", address: "1", phone: "0312345601" });
  const b = await createVenue({ name: "Other Hall", area: "KL", address: "2", phone: "0312345602" });
  if (!a.ok || !b.ok) throw new Error("venue");
  venueA = a.venue.id;
  venueB = b.venue.id;
  const c = await createCourt({ venueId: venueA, name: "Gym floor", sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 20 });
  if (!c.ok) throw new Error("court");
  court = c.court.id;
  staff = await member(venueA, "desk");
  otherDesk = await member(venueB, "desk");
});

afterEach(() => vi.useRealTimers());

/** A booking on the hour from `hour`, made just before it; the clock then set `minutesIn` minutes into it. */
async function booking(hour: number, minutesIn = 15) {
  const date = todayISO("Asia/Kuala_Lumpur");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${date}T${String(hour - 2).padStart(2, "0")}:00:00+08:00`));
  const made = await createBooking({ courtId: court, date, hours: [hour], name: `Customer ${++seq}`, phone: `0171${String(seq).padStart(6, "0")}` });
  if (!made.ok) throw new Error(made.error);
  vi.setSystemTime(new Date(new Date(`${date}T${String(hour).padStart(2, "0")}:00:00+08:00`).getTime() + minutesIn * 60_000));
  return made.booking;
}

const post = (who: { cookie: string } | null, body: unknown) =>
  checkInRoute.POST(
    new NextRequest("http://localhost/api/admin/check-in", {
      method: "POST",
      headers: { "content-type": "application/json", ...(who ? { cookie: who.cookie } : {}) },
      body: JSON.stringify(body),
    })
  );

const row = async (bookingId: number) =>
  (await getDb()
    .prepare("SELECT source, checked_in_by_admin_id, checked_in_by_name, verified_via, confirmed_at, confirmed_by_name FROM check_ins WHERE booking_id = ?")
    .all(bookingId)) as { source: string; checked_in_by_admin_id: number | null; checked_in_by_name: string | null; verified_via: string | null; confirmed_at: string | null; confirmed_by_name: string | null }[];

describe("what the scanner read", () => {
  it("is a booking's check-in link, its token, a booking code, the venue's poster, or nothing of ours", () => {
    const token = "0123456789abcdef0123456789abcdef";
    expect(readScannedCode(`https://book.example.my/checkin/${token}`)).toEqual({ kind: "token", token });
    expect(readScannedCode(`https://book.example.my/checkin/${token}?x=1`)).toEqual({ kind: "token", token });
    expect(readScannedCode(token)).toEqual({ kind: "token", token });
    expect(readScannedCode(" ms-7k2pqx ")).toEqual({ kind: "code", code: "MS-7K2PQX" });
    expect(readScannedCode("7K2PQX")).toEqual({ kind: "code", code: "MS-7K2PQX" });
    expect(readScannedCode("https://book.example.my/checkin/entry/12")).toEqual({ kind: "poster" });
    expect(readScannedCode("https://example.com/menu")).toEqual({ kind: "other" });
    expect(readScannedCode(`https://book.example.my/checkin/${token}extra`)).toEqual({ kind: "other" });
  });
});

describe("scanning a customer's QR code", () => {
  it("checks the booking in once, keeping who scanned it and how, and logs it; a second scan says when and by whom", async () => {
    const b = await booking(9);
    const res = await post(staff, { token: b.checkInToken, via: "scan" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scanned).toMatchObject({ code: b.code, name: b.name, courtName: "Gym floor", paymentStatus: "unpaid", sharesPaid: 0 });
    expect(body.arrival).toMatchObject({ source: "desk", byName: staff.name, via: "scan" });
    expect(await row(b.id)).toEqual([expect.objectContaining({ source: "desk", checked_in_by_admin_id: staff.id, checked_in_by_name: staff.name, verified_via: "scan" })]);
    const log = await listActivity([venueA], { bookingCode: b.code });
    expect(log.map((a) => a.action)).toContain("checkin.verified");
    expect(log.find((a) => a.action === "checkin.verified")).toMatchObject({ adminName: staff.name, detail: "Scanned the customer's QR code" });

    const again = await post(staff, { token: b.checkInToken, via: "scan" });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "CHECKIN_ALREADY", arrival: { byName: staff.name, via: "scan" }, booking: { code: b.code } });
    expect(await row(b.id)).toHaveLength(1);
    // Nothing paid by being checked in.
    expect(((await getDb().prepare("SELECT payment_status FROM bookings WHERE id = ?").get(b.id)) as { payment_status: string }).payment_status).toBe("unpaid");
  });

  it("a typed booking code is the same check-in, kept as typed", async () => {
    const b = await booking(10);
    const res = await post(staff, { code: b.code.toLowerCase(), via: "code" });
    expect(res.status).toBe(200);
    expect(await row(b.id)).toEqual([expect.objectContaining({ verified_via: "code", checked_in_by_name: staff.name })]);
    expect((await listActivity([venueA], { bookingCode: b.code })).find((a) => a.action === "checkin.verified")?.detail).toBe("Typed the booking code into the scanner");
  });

  it("says what was paid towards the booking already, so the scanner shows what is due, not the whole price", async () => {
    const b = await booking(11);
    // A player's share (or a deposit) paid online before they came.
    await getDb().prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(3, b.id);
    const res = await post(staff, { code: b.code, via: "code" });
    expect(res.status).toBe(200);
    expect((await res.json()).scanned).toMatchObject({ code: b.code, totalPrice: b.totalPrice, sharesPaid: 3, paymentStatus: "unpaid" });
  });

  it("two scans at the same moment check in once: one checked in, the other told it is in already", async () => {
    const b = await booking(11);
    const answers = await Promise.all([post(staff, { token: b.checkInToken, via: "scan" }), post(staff, { token: b.checkInToken, via: "scan" })]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    const refused = await answers.find((r) => r.status === 409)!.json();
    expect(refused.code).toBe("CHECKIN_ALREADY");
    expect(await row(b.id)).toHaveLength(1);
    expect((await listActivity([venueA], { bookingCode: b.code })).filter((a) => a.action === "checkin.verified")).toHaveLength(1);
  });

  it("is refused to staff of another venue and to nobody signed in, and checks nobody in", async () => {
    const b = await booking(12);
    // Another venue's booking answers exactly as one that does not exist, by its token or its code (OPS-17).
    const unknown = await post(otherDesk, { code: "MS-NOSUCH" });
    expect(unknown.status).toBe(404);
    const unknownBody = await unknown.json();
    for (const ask of [{ token: b.checkInToken, via: "scan" }, { code: b.code }, { code: b.code, out: true }]) {
      const res = await post(otherDesk, ask);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(unknownBody);
    }
    expect((await post(null, { token: b.checkInToken, via: "scan" })).status).toBe(401);
    expect(await row(b.id)).toHaveLength(0);
    // A token nobody holds is not found, whoever asks.
    expect((await post(staff, { token: "f".repeat(32), via: "scan" })).status).toBe(404);
    expect((await post(otherDesk, { token: "f".repeat(32), via: "scan" })).status).toBe(404);
  });

  it("keeps the check-in window and refuses a cancelled booking", async () => {
    const early = await booking(15, -90);
    const res = await post(staff, { token: early.checkInToken, via: "scan" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/opens 60 minutes before/);
    expect(await row(early.id)).toHaveLength(0);

    const gone = await booking(16);
    await adminCancelBooking(gone.code);
    const cancelled = await post(staff, { token: gone.checkInToken, via: "scan" });
    expect(cancelled.status).toBe(409);
    expect((await cancelled.json()).code).toBe("BOOKING_WAS_CANCELLED");
    expect(await row(gone.id)).toHaveLength(0);
  });

  it("a customer who checked themselves in is confirmed by the scan: still their self check-in, now seen by staff", async () => {
    const b = await booking(13);
    expect((await checkInByToken(b.checkInToken!)).ok).toBe(true);
    const res = await post(staff, { token: b.checkInToken, via: "scan" });
    expect(res.status).toBe(200);
    expect(await row(b.id)).toEqual([expect.objectContaining({ source: "self", verified_via: "scan", confirmed_by_name: staff.name, confirmed_at: expect.anything() })]);
    const actions = (await listActivity([venueA], { bookingCode: b.code })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["checkin.confirmed", "checkin.verified"]));
    // Seen once: a second scan changes nothing.
    const again = await post(staff, { token: b.checkInToken, via: "scan" });
    expect(again.status).toBe(409);
    expect((await again.json()).arrival).toMatchObject({ source: "self", confirmedByName: staff.name, via: "scan" });
  });

  it("refuses a way of verifying it does not know, or one sent with a check-out", async () => {
    const b = await booking(14);
    expect((await post(staff, { token: b.checkInToken, via: "magic" })).status).toBe(400);
    expect((await post(staff, { code: b.code, via: "scan", out: true })).status).toBe(400);
    expect(await row(b.id)).toHaveLength(0);
  });
});

describe("check-ins without the scanner", () => {
  it("record who checked them in, with no scan or code claimed", async () => {
    const b = await booking(17);
    expect((await post(staff, { code: b.code })).status).toBe(200);
    expect(await row(b.id)).toEqual([expect.objectContaining({ source: "desk", checked_in_by_name: staff.name, verified_via: null })]);
    expect((await listActivity([venueA], { bookingCode: b.code })).map((a) => a.action)).not.toContain("checkin.verified");
    // The other venue's id is real, so the 404 above was the venue rule and not a missing venue.
    expect(venueB).toBeGreaterThan(0);
  });
});
