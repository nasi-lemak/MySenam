import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { registerUser } from "../src/lib/auth";
import { issueCounterPromoProof, counterPromoUser, COUNTER_PROMO_MINUTES, offersCounterPromoProof } from "../src/lib/counter-promo-proof";
import { phoneNumber } from "../src/lib/phone-check";
import { groupIntoBusiness } from "../src/lib/branches";
import { getDb } from "../src/lib/db";
import { authenticateAdmin, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import {
  applyPromo,
  cancelBooking,
  createBooking,
  createBookingSeries,
  createCourt,
  createPromoCode,
  createVenue,
  issuePass,
  quotePromo,
} from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Promo codes for a first booking (brief 9b; docs/features/pricing.md#first-time-codes). Eligibility is a signed-in
 * account's, never a number typed without one; "first" is no booking (not cancelled), pass or membership (not void) in
 * the code's scope before, by the account or with its number, apart from the bookings of the same request; one
 * first-time discount per account in a scope, held by a unique key so that two requests at once cannot both take it.
 */

await ensureBootstrapAdmin();
const ADMIN_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const day = (n: number) => addDays(todayISO(), n);

let hallA: number;
let hallB: number;
let lone: number;
const court: Record<number, number> = {};

async function venueWithCourt(name: string, phone: string) {
  const v = await createVenue({ name, area: "Cheras", address: `1 Jalan ${name}`, phone, openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  court[v.venue.id] = c.court.id;
  return v.venue.id;
}

let n = 0;
async function account(phone: string) {
  const made = await registerUser({ name: `First Timer ${++n}`, email: `first${n}@first-time.test`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

async function code(venueId: number, name: string, over: Partial<Parameters<typeof createPromoCode>[0]> = {}) {
  const r = await createPromoCode({
    venueId,
    code: name,
    description: "Your first game",
    kind: "amount",
    value: 5,
    validFrom: todayISO(),
    validTo: day(90),
    firstTime: true,
    adminId: ADMIN_ID,
    ...over,
  });
  if (!r.ok) throw new Error(r.error);
  return r.promo;
}

async function book(venueId: number, date: string, hour: number, who: { phone: string; userId?: number }) {
  const r = await createBooking({ courtId: court[venueId], date, hours: [hour], name: "First Timer", phone: who.phone, ...(who.userId ? { userId: who.userId } : {}) });
  if (!r.ok) throw new Error(r.error);
  return r.booking;
}

beforeAll(async () => {
  hallA = await venueWithCourt("Hall A", "0312340101");
  hallB = await venueWithCourt("Hall B", "0312340102");
  lone = await venueWithCourt("Lone Hall", "0312340103");
  const grouped = await groupIntoBusiness({ name: "First Group", venueIds: [hallA, hallB] });
  if (!grouped.ok) throw new Error(grouped.error);
});

describe("a first-time code", () => {
  it("is made with first_time and said so", async () => {
    const p = await code(lone, "HELLO5");
    expect(p.firstTime).toBe(true);
    expect(p.branches).toEqual([]);
  });

  it("goes to a signed-in account with no booking here before, once", async () => {
    const me = await account("0171110001");
    const booking = await book(lone, day(3), 10, { phone: me.phone, userId: me.id });
    const applied = await applyPromo(booking.id, "HELLO5");
    expect(applied).toMatchObject({ ok: true, discount: 5, newTotal: 15 });
    // Its use is held by the account's key for this venue.
    const use = (await getDb().prepare("SELECT first_key FROM promo_uses WHERE booking_id = ?").get(booking.id)) as { first_key: string };
    expect(use.first_key).toBe(`v${lone}:u${me.id}`);
    // A second booking is not a first one.
    const again = await book(lone, day(4), 10, { phone: me.phone, userId: me.id });
    expect(await applyPromo(again.id, "HELLO5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
  });

  it("is refused to a typed number without an account, before booking and at booking", async () => {
    const guest = await book(lone, day(5), 11, { phone: "0171110002" });
    expect(await applyPromo(guest.id, "HELLO5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_SIGN_IN" });
    const quoted = await quotePromo({ venueId: lone, code: "HELLO5", sport: "badminton", date: day(5), hours: 1, startMin: 660, endMin: 720, price: 20, customer: null });
    expect(quoted).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_SIGN_IN" });
  });

  it("is refused where the account's number booked here before as a guest, and not for a cancelled booking", async () => {
    const phone = "0171110003";
    const earlier = await book(lone, day(6), 12, { phone });
    const me = await account(phone);
    const quote = () => quotePromo({ venueId: lone, code: "HELLO5", sport: "badminton", date: day(7), hours: 1, startMin: 720, endMin: 780, price: 20, customer: { userId: me.id, phone } });
    expect(await quote()).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
    // Cancelled, it never happened: the account is a first-timer again.
    expect((await cancelBooking(earlier.code, phone)).ok).toBe(true);
    expect(await quote()).toMatchObject({ ok: true, discount: 5 });
  });

  it("counts a pass bought here as having been here", async () => {
    const me = await account("0171110004");
    const pass = await issuePass({ venueId: lone, name: "Ten", entries: 10, price: 150, holderName: "First Timer", holderPhone: me.phone, expiresOn: day(60), adminId: ADMIN_ID, userId: me.id });
    expect(pass.ok).toBe(true);
    const booking = await book(lone, day(8), 13, { phone: me.phone, userId: me.id });
    expect(await applyPromo(booking.id, "HELLO5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
  });

  it("is judged at its venue alone, or at every branch for a code that covers others", async () => {
    await code(hallA, "HALLA5");
    await code(hallA, "GROUP5", { branchIds: [hallB] });
    const me = await account("0171110005");
    // Booked at Hall B before: still a first-timer at Hall A for a code of Hall A's own...
    await book(hallB, day(3), 9, { phone: me.phone, userId: me.id });
    const atA = await book(hallA, day(4), 9, { phone: me.phone, userId: me.id });
    const q = (c: string) => quotePromo({ venueId: hallA, code: c, sport: "badminton", date: day(4), hours: 1, startMin: 540, endMin: 600, price: 20, customer: { userId: me.id, phone: me.phone, bookingId: atA.id } });
    expect(await q("HALLA5")).toMatchObject({ ok: true });
    // ...but not for one good at every branch of the business.
    expect(await q("GROUP5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
    // The business's first-time key is per business.
    const other = await account("0171110006");
    const fresh = await book(hallB, day(5), 9, { phone: other.phone, userId: other.id });
    expect(await applyPromo(fresh.id, "GROUP5")).toMatchObject({ ok: true });
    const use = (await getDb().prepare("SELECT first_key FROM promo_uses WHERE booking_id = ?").get(fresh.id)) as { first_key: string };
    expect(use.first_key).toMatch(/^b\d+:u\d+$/);
  });

  it("covers the first week of a weekly booking, not every week", async () => {
    const me = await account("0171110007");
    const series = await createBookingSeries({ courtId: court[lone], date: day(9), weeks: 3, hours: [15], name: "First Timer", phone: me.phone, userId: me.id });
    if (!series.ok) throw new Error(series.error);
    const results = [];
    for (const b of series.bookings) results.push(await applyPromo(b.id, "HELLO5"));
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual(["ok", "PROMO_FIRST_TIME_ONCE", "PROMO_FIRST_TIME_ONCE"]);
  });

  it("is taken once when two requests by the same account claim it at the same moment", async () => {
    const me = await account("0171110008");
    await code(lone, "RACE5", { firstTime: true });
    // Two bookings made side by side (each is the other's "earlier booking" once both exist): at most one discount.
    const [one, two] = await Promise.all([book(lone, day(10), 16, { phone: me.phone, userId: me.id }), book(lone, day(10), 17, { phone: me.phone, userId: me.id })]);
    const both = await Promise.all([applyPromo(one.id, "RACE5"), applyPromo(two.id, "RACE5")]);
    expect(both.filter((r) => r.ok)).toHaveLength(0);
    // Where the earlier-booking check cannot see the other (each made by its own request, the check raced), the
    // database holds the account's one first-time use in this venue: a second use with the same key is refused.
    const db = getDb();
    const promoId = ((await db.prepare("SELECT id FROM promo_codes WHERE code = 'RACE5'").get()) as { id: number }).id;
    await db.prepare("INSERT INTO promo_uses (promo_id, booking_id, discount, first_key) VALUES (?, ?, 0, ?)").run(promoId, one.id, `v${lone}:u${me.id}`);
    await expect(db.prepare("INSERT INTO promo_uses (promo_id, booking_id, discount, first_key) VALUES (?, ?, 0, ?)").run(promoId, two.id, `v${lone}:u${me.id}`)).rejects.toThrow(
      /promo_uses_first_once/
    );
  });

  it("gives one discount when the weeks of one weekly booking (none an earlier booking of another) claim it at once", async () => {
    const me = await account("0171110010");
    await code(lone, "RACE7", { firstTime: true });
    const series = await createBookingSeries({ courtId: court[lone], date: day(13), weeks: 3, hours: [19], name: "First Timer", phone: me.phone, userId: me.id });
    if (!series.ok) throw new Error(series.error);
    const results = await Promise.all(series.bookings.map((b) => applyPromo(b.id, "RACE7")));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    for (const r of results) if (!r.ok) expect(r.code).toBe("PROMO_FIRST_TIME_ONCE");
  });

  it("refuses the second of two claims racing through applyPromo for one account", async () => {
    const me = await account("0171110009");
    await code(lone, "RACE6", { firstTime: true });
    const first = await book(lone, day(11), 18, { phone: me.phone, userId: me.id });
    // The first claim succeeds; a second booking made after it, claimed at once twice, gets nothing.
    expect(await applyPromo(first.id, "RACE6")).toMatchObject({ ok: true });
    const second = await book(lone, day(12), 18, { phone: me.phone, userId: me.id });
    const again = await Promise.all([applyPromo(second.id, "RACE6"), applyPromo(second.id, "RACE6")]);
    expect(again.every((r) => !r.ok)).toBe(true);
    const uses = (await getDb().prepare("SELECT COUNT(*) AS n FROM promo_uses u JOIN promo_codes p ON p.id = u.promo_id WHERE p.code = 'RACE6'").get()) as { n: number | string };
    expect(Number(uses.n)).toBe(1);
  });
});


describe("customer-authorized counter promo (B162)", () => {
  async function verify(me: Awaited<ReturnType<typeof account>>) {
    await getDb().prepare("UPDATE users SET verified_phone = ?, phone_verified_at = datetime('now') WHERE id = ?").run(phoneNumber(me.phone), me.id);
  }

  it("requires a currently verified phone and binds the opaque consent to venue, code, number and time", async () => {
    const me = await account("0171110020");
    expect(await issueCounterPromoProof(me.id, lone, "HELLO5")).toBeNull();
    await verify(me);
    const now = Date.now();
    const proof = (await issueCounterPromoProof(me.id, lone, "HELLO5", now))!;
    expect(proof).toBeTruthy();
    expect(proof).not.toContain(me.phone);
    expect(await counterPromoUser(proof, lone, "hello5", "+60 17 111 0020", now)).toBe(me.id);
    expect(await counterPromoUser(proof, hallA, "HELLO5", me.phone, now)).toBeNull();
    expect(await counterPromoUser(proof, lone, "OTHER5", me.phone, now)).toBeNull();
    expect(await counterPromoUser(proof, lone, "HELLO5", "0171110021", now)).toBeNull();
    expect(await counterPromoUser(proof, lone, "HELLO5", me.phone, now + COUNTER_PROMO_MINUTES * 60_000)).toBeNull();
    expect(await counterPromoUser(proof.slice(0, 12) + (proof[12] === "A" ? "B" : "A") + proof.slice(13), lone, "HELLO5", me.phone, now)).toBeNull();
    // Editing the account phone invalidates a previously issued proof even if an old verification survives.
    await getDb().prepare("UPDATE users SET phone = ? WHERE id = ?").run("0171110021", me.id);
    expect(await counterPromoUser(proof, lone, "HELLO5", me.phone, now)).toBeNull();
  });

  it("claims the same first-time account key at the desk without linking booking ownership; a replay cannot claim it again", async () => {
    const me = await account("0171110022");
    await verify(me);
    await code(lone, "DESK5");
    const proof = (await issueCounterPromoProof(me.id, lone, "DESK5"))!;
    const first = await createBooking({ courtId: court[lone], date: day(12), hours: [10], name: me.name, phone: me.phone, by: "staff" });
    if (!first.ok) throw new Error(first.error);
    expect(await applyPromo(first.booking.id, "DESK5")).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_SIGN_IN" });
    expect(await applyPromo(first.booking.id, "DESK5", proof)).toMatchObject({ ok: true, discount: 5, newTotal: 15 });
    expect(await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(first.booking.id)).toEqual({ user_id: null });
    expect(await getDb().prepare("SELECT first_key FROM promo_uses WHERE booking_id = ?").get(first.booking.id)).toEqual({ first_key: `v${lone}:u${me.id}` });
    const second = await createBooking({ courtId: court[lone], date: day(12), hours: [11], name: me.name, phone: me.phone, by: "staff" });
    if (!second.ok) throw new Error(second.error);
    expect(await applyPromo(second.booking.id, "DESK5", proof)).toMatchObject({ ok: false, code: "PROMO_FIRST_TIME_ONLY" });
  });

  it("is offered on a venue's page only where a first-time code is good there now", async () => {
    const plain = await venueWithCourt("Plain Hall", "0312340109");
    expect(await offersCounterPromoProof(plain)).toBe(false);
    await code(plain, "ANYONE5", { firstTime: false });
    expect(await offersCounterPromoProof(plain)).toBe(false);
    await code(plain, "FIRST5");
    expect(await offersCounterPromoProof(plain)).toBe(true);
    // Past its last date it offers nothing.
    expect(await offersCounterPromoProof(plain, day(91))).toBe(false);
  });

  it("does not accept counter proof on a customer booking or a different phone", async () => {
    const me = await account("0171110023");
    await verify(me);
    const proof = (await issueCounterPromoProof(me.id, lone, "DESK5"))!;
    const online = await book(lone, day(13), 10, { phone: me.phone, userId: me.id });
    expect(await applyPromo(online.id, "DESK5", proof)).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
    const wrong = await createBooking({ courtId: court[lone], date: day(13), hours: [11], name: me.name, phone: "0171110024", by: "staff" });
    if (!wrong.ok) throw new Error(wrong.error);
    expect(await applyPromo(wrong.booking.id, "DESK5", proof)).toMatchObject({ ok: false, code: "PROMO_COUNTER_PROOF" });
  });
});
