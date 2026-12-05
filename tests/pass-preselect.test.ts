import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { passToOffer, type OfferablePass } from "../src/lib/pass-rules";
import { phoneKey } from "../src/lib/phone";
import { cancelBooking, createCourt, createVenue, getPass, issuePass, listPassEntries } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * The pass the booking form chooses for the customer (ADR 0097, `passToOffer`): the one ending soonest that pays for the
 * whole booking by itself, never two together; and what happens when two bookings sent at once both carry it (the server
 * spends it once, under the booking's lock, and a cancellation gives the entry back).
 */

const today = todayISO();
const PHONE = "012-345 6789";
let id = 0;
const pass = (over: Partial<OfferablePass> = {}): OfferablePass => ({
  id: ++id,
  code: `PS-${id}`,
  venueId: 1,
  sport: null,
  kind: "session",
  entryMinutes: null,
  maxMinutes: null,
  remaining: 5,
  holderName: "Aisyah",
  holderPhone: "0123456789",
  expiresOn: addDays(today, 30),
  scope: "booking",
  ...over,
});
const booking = (over: Partial<Parameters<typeof passToOffer>[1]> = {}): Parameters<typeof passToOffer>[1] => ({
  venueId: 1,
  sport: "badminton",
  lastDate: addDays(today, 2),
  minutes: 60,
  weeks: 1,
  places: [{ placeId: null, customer: true, participantId: null, name: "Aisyah" }],
  players: 1,
  soldByPlace: false,
  bookerName: "Aisyah",
  phone: PHONE,
  samePhone: (a, b) => phoneKey(a) === phoneKey(b),
  ...over,
});

describe("the pass chosen for the customer", () => {
  it("is the one ending soonest of those that pay, with what it uses and what is left", () => {
    const later = pass({ expiresOn: addDays(today, 60) });
    const sooner = pass({ expiresOn: addDays(today, 10), remaining: 3 });
    expect(passToOffer([later, sooner], booking())).toEqual({ pass: sooner, units: 1, left: 2 });
  });

  it("puts a pass with no end date last", () => {
    const endless = pass({ expiresOn: undefined as unknown as string });
    const dated = pass({ expiresOn: addDays(today, 90) });
    expect(passToOffer([endless, dated], booking())?.pass).toBe(dated);
    expect(passToOffer([endless], booking())?.pass).toBe(endless);
  });

  it("passes over one that does not cover the whole booking, for the next that does", () => {
    const short = pass({ expiresOn: addDays(today, 5), kind: "time", remaining: 30 });
    const enough = pass({ expiresOn: addDays(today, 20), kind: "time", remaining: 120 });
    expect(passToOffer([short, enough], booking({ minutes: 90 }))).toMatchObject({ pass: enough, units: 90, left: 30 });
  });

  it("counts every week of a weekly booking, and needs the pass good on its last date", () => {
    const four = pass({ remaining: 4, expiresOn: addDays(today, 40) });
    expect(passToOffer([four], booking({ weeks: 4, lastDate: addDays(today, 23) }))).toMatchObject({ units: 4, left: 0 });
    expect(passToOffer([four], booking({ weeks: 5, lastDate: addDays(today, 30) }))).toBeNull();
    const ending = pass({ remaining: 9, expiresOn: addDays(today, 10) });
    expect(passToOffer([ending], booking({ weeks: 3, lastDate: addDays(today, 16) }))).toBeNull();
  });

  it("chooses none that the booking's rules refuse: another venue or activity, a lesson pack, a day pass, too long, spent, or another number", () => {
    const refused = [
      pass({ venueId: 2 }),
      pass({ sport: "tennis" }),
      pass({ coachId: 7 }),
      pass({ dayPass: true }),
      pass({ maxMinutes: 60 }),
      pass({ unusableReason: "No entries left" }),
      pass({ holderPhone: "0199999999" }),
    ];
    expect(passToOffer(refused, booking({ minutes: 120 }))).toBeNull();
    // The holder's number written another way is the same number.
    expect(passToOffer([pass({ holderPhone: "+60 12-345 6789" })], booking())?.pass.holderPhone).toBe("+60 12-345 6789");
    expect(passToOffer([pass()], booking({ phone: "" }))).toBeNull();
  });

  it("never combines passes: a booking only several would cover gets none", () => {
    const mine = pass({ scope: "participant", holderParticipantId: null });
    const two = [
      { placeId: null, customer: true, participantId: null, name: "Aisyah" },
      { placeId: null, customer: false, participantId: 4, name: "Adam" },
    ];
    expect(passToOffer([mine], booking())).toMatchObject({ pass: mine, units: 1 });
    expect(passToOffer([mine, pass({ scope: "participant", holderParticipantId: 4 })], booking({ places: two, players: 2 }))).toBeNull();
    // A pass spent once for each place still pays for the booking by itself.
    expect(passToOffer([pass({ scope: "places", remaining: 2 })], booking({ places: two, players: 2 }))).toMatchObject({ units: 2, left: 0 });
  });
});

describe("two bookings carrying the same pass at once", () => {
  let courtId: number;
  let cookie: string;
  const date = addDays(today, 2);

  beforeAll(async () => {
    const v = await createVenue({ name: "Preselect Hall", area: "PJ", address: "1", phone: "0312345600" });
    if (!v.ok) throw new Error("venue");
    const c = await createCourt({ venueId: v.venue.id, name: "C1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error("court");
    courtId = c.court.id;
    const u = await registerUser({ name: "Aisyah", email: "aisyah@preselect.test", phone: "0123456789", password: "password-123" });
    if (!u.ok) throw new Error(u.error);
    cookie = `${SESSION_COOKIE}=${(await createSession(u.user.id)).token}`;
  });

  const post = (hour: number, code: string) =>
    book(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ courtId, date, hours: [hour], name: "Aisyah", phone: "0123456789", payWithPasses: [code] }),
      })
    );

  it("spends the last entry once: one booking paid by it, the other booked unpaid and told why; cancelling gives it back", async () => {
    const v = (await getPassVenue(courtId))!;
    const sold = await issuePass({ venueId: v, name: "1 session", entries: 1, price: 15, holderName: "Aisyah", holderPhone: "0123456789", expiresOn: addDays(today, 30), adminId: null });
    if (!sold.ok) throw new Error(JSON.stringify(sold));
    const answers = await Promise.all([post(9, sold.pass.code), post(10, sold.pass.code)]);
    const bodies = await Promise.all(answers.map((r) => r.json()));
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
    const paid = bodies.filter((b) => b.booking.paymentStatus === "paid");
    const unpaid = bodies.filter((b) => b.booking.paymentStatus !== "paid");
    expect(paid).toHaveLength(1);
    expect(unpaid).toHaveLength(1);
    expect(unpaid[0].walletError).toBeTruthy();
    expect((await getPass(sold.pass.code))!.remaining).toBe(0);
    expect((await listPassEntries(sold.pass.id)).filter((e) => e.delta < 0)).toHaveLength(1);

    expect((await cancelBooking(paid[0].booking.code, "0123456789")).ok).toBe(true);
    expect((await getPass(sold.pass.code))!.remaining).toBe(1);
    const ledger = (await listPassEntries(sold.pass.id)).reduce((n, e) => n + e.delta, 0);
    expect(1 + ledger).toBe(1);
  });
});

async function getPassVenue(court: number): Promise<number | null> {
  const { getCourt } = await import("../src/lib/store");
  return (await getCourt(court))?.venueId ?? null;
}
