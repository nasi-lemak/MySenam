import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { openGame, setPlayerLevel } from "../src/lib/games";
import { makeItHappen } from "../src/lib/make-it-happen";
import { alternativesFor, COST, type Alternative } from "../src/lib/make-it-happen-alternatives";
import type { PlayIntent } from "../src/lib/play-intent";
import { savePlayIntent } from "../src/lib/play-intents";
import { saveProfile } from "../src/lib/player-profiles";
import { setProposalConsent } from "../src/lib/session-proposals";
import { createBooking, createCourt, createVenue, searchAvailability } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * When Make It Happen finds nothing as asked (docs/features/matchmaking.md#when-nothing-matches): at most four
 * alternatives from real availability and today's prices, ranked by how far each is from the request, each saying the one
 * thing it changes, and nothing else changed without saying so: the activity, date, length and party always as asked;
 * the time, area and budget too unless the change names them.
 */

const sport = "badminton";
const area = "Altville";
let venueA: number;
let courtA: number;
let venueB: number;
let n = 0;

async function user(adult = true): Promise<User> {
  n++;
  const made = await registerUser({ name: `Alt Player${n}`, email: `alt${n}@example.my`, phone: `01755530${String(n).padStart(2, "0")}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(made.user.id);
  if (!(await saveProfile(made.user.id, { adult })).ok) throw new Error("profile");
  await setPlayerLevel(made.user.id, sport, "intermediate");
  return made.user;
}

const intentOn = (days: number, over: Partial<PlayIntent> = {}): PlayIntent =>
  ({ sport, area, date: addDays(todayISO(), days), fromHour: 18, toHour: 19, minutes: 60, people: 1, maxShare: null, ...over });

/** Every alternative keeps what it does not name: activity, date, length and party always; time, area and budget unless named. */
function keepsTheRest(alts: Alternative[], intent: PlayIntent) {
  for (const a of alts) {
    const codes = a.changes.map((c) => c.code);
    expect(codes.length).toBeGreaterThan(0);
    expect(a.date).toBe(intent.date);
    if (a.kind !== "class") expect(a.minutes).toBeGreaterThanOrEqual(intent.minutes);
    if (a.kind === "court") expect(a.minutes).toBe(intent.minutes);
    expect(a.people).toBe(codes.includes("WITH_PLAYER") ? 2 : intent.people);
    const inWindow = a.startMin >= intent.fromHour * 60 && a.startMin <= intent.toHour * 60;
    expect(inWindow).toBe(!codes.includes("EARLIER") && !codes.includes("LATER"));
    for (const c of a.changes) {
      if (c.code === "EARLIER") expect(Number(c.vars.minutes)).toBe(intent.fromHour * 60 - a.startMin);
      if (c.code === "LATER") expect(Number(c.vars.minutes)).toBe(a.startMin - intent.toHour * 60);
    }
    if (!codes.includes("AREA")) expect(a.area).toBe(intent.area);
    if (intent.maxShare !== null && !codes.includes("BUDGET")) {
      const each = a.priceIs === "total" ? a.price / a.people : a.price;
      expect(each).toBeLessThanOrEqual(intent.maxShare);
    }
    if (a.kind === "court") {
      // The booking page gets every detail, so nothing is typed again.
      const q = new URL(a.href!, "https://x").searchParams;
      expect(q.get("sport")).toBe(intent.sport);
      expect(q.get("date")).toBe(intent.date);
      expect(q.get("minutes")).toBe(String(intent.minutes));
      expect(q.get("start")).toBe(String(a.startMin));
      expect(q.get("places")).toBe(intent.people > 1 ? String(intent.people) : null);
    }
  }
  // Best first by the published points, and never more than four.
  expect(alts.length).toBeLessThanOrEqual(4);
  expect(alts.map((a) => a.cost)).toEqual([...alts.map((a) => a.cost)].sort((x, y) => x - y));
}

beforeAll(async () => {
  vi.stubEnv("MYSENAM_MARKETPLACE", "on");
  const a = await createVenue({ name: "Alt Hall", area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  const b = await createVenue({ name: "Side Hall", area: "Altside", address: "Test", phone: "0312345679", openHour: 8, closeHour: 23 });
  if (!a.ok || !b.ok) throw new Error("venue");
  venueA = a.venue.id;
  venueB = b.venue.id;
  // About 2.5 km apart, far from any other venue.
  await getDb().prepare("UPDATE venues SET lat = 5.4, lng = 100.3 WHERE id = ?").run(venueA);
  await getDb().prepare("UPDATE venues SET lat = 5.42, lng = 100.31 WHERE id = ?").run(venueB);
  const ca = await createCourt({ venueId: venueA, name: "Court A", sport, offPeakRate: 30, peakRate: 40 });
  const cb = await createCourt({ venueId: venueB, name: "Court B", sport, offPeakRate: 30, peakRate: 40 });
  if (!ca.ok || !cb.ok) throw new Error("court");
  courtA = ca.court.id;
});
afterAll(() => vi.unstubAllEnvs());

describe("alternatives when nothing matches", () => {
  it("offers the nearest free times before and after, a later public game and a nearby area, ranked by what changes", async () => {
    const intent = intentOn(2);
    const host = await user();
    const blocked = await createBooking({ courtId: courtA, date: intent.date, start: 18 * 60, minutes: 120, name: host.name, phone: host.phone, email: host.email, userId: host.id });
    if (!blocked.ok) throw new Error(JSON.stringify(blocked));
    const later = await createBooking({ courtId: courtA, date: intent.date, start: 20 * 60, minutes: 60, name: host.name, phone: host.phone, email: host.email, userId: host.id });
    if (!later.ok) throw new Error(JSON.stringify(later));
    const game = await openGame(host.id, { bookingCode: later.booking.code, spots: 3, level: null, share: 5, autoAccept: true, visibility: "public" });
    if (!game.ok) throw new Error(game.error);

    const found = await makeItHappen(intent, null, [venueA, venueB]);
    expect(found.games).toEqual([]);
    expect(found.courts).toEqual([]);
    expect(found.nothing).toBe(true);
    const alts = found.alternatives;
    keepsTheRest(alts, intent);
    expect(alts.map((a) => [a.kind, a.changes.map((c) => c.code).join(), a.cost])).toEqual([
      ["court", "EARLIER", 2 * COST.halfHour],
      ["game", "LATER", 2 * COST.halfHour],
      ["court", "AREA", COST.area + 2 * COST.perTwoKm],
      ["court", "LATER", 4 * COST.halfHour],
    ]);
    expect(alts[0]).toMatchObject({ venue: "Alt Hall", place: "Court A", startMin: 17 * 60, changes: [{ code: "EARLIER", vars: { minutes: 60 } }] });
    expect(alts[1]).toMatchObject({ href: `/games?game=${game.game.id}`, price: 5, priceIs: "each", changes: [{ code: "LATER", vars: { minutes: 60 } }] });
    expect(alts[2]).toMatchObject({ venue: "Side Hall", area: "Altside", startMin: 18 * 60, changes: [{ code: "AREA", vars: { area: "Altside", from: area, km: 5 } }] });
    expect(alts[3]).toMatchObject({ startMin: 21 * 60, changes: [{ code: "LATER", vars: { minutes: 120 } }] });
    // Prices are court search's own, today: the same total the booking page quotes.
    const asSearched = await searchAvailability({ sport, area, date: intent.date, fromHour: 17, toHour: 17, minutes: 60, venueIds: [venueA] });
    expect(alts[0].price).toBe(asSearched[0].totalPrice);
  });

  it("says by how much a court is over budget, and never offers one over budget otherwise", async () => {
    const intent = intentOn(3, { maxShare: 10 });
    const alts = await alternativesFor(intent, null, [venueA, venueB]);
    keepsTheRest(alts, intent);
    expect(alts).toHaveLength(1);
    const [a] = alts;
    expect(a.changes[0].code).toBe("BUDGET");
    expect(a.changes[0].vars).toEqual({ more: a.price - 10, each: a.price });
    expect(a.cost).toBe(COST.budget + Math.ceil(((a.price - 10) / 10) * 10) * COST.perTenPercent);
  });

  it("offers a compatible opted-in player for a request saved as it is, the court's half within the budget", async () => {
    const intent = intentOn(4, { maxShare: 25 });
    const a = await user();
    const b = await user();
    const ai = (await savePlayIntent(a.id, intent))!;
    const bi = (await savePlayIntent(b.id, { ...intent, fromHour: 18, toHour: 20 }))!;
    expect((await setProposalConsent(a.id, ai, true)).ok).toBe(true);
    expect((await setProposalConsent(b.id, bi, true)).ok).toBe(true);
    const found = await makeItHappen(intent, a.id, [venueA, venueB]);
    expect(found.nothing).toBe(true);
    keepsTheRest(found.alternatives, intent);
    const [first] = found.alternatives;
    expect(first).toMatchObject({ kind: "player", people: 2, priceIs: "each", cost: COST.withPlayer, propose: { intentId: ai, userId: b.id, name: "Alt P." } });
    expect(first.changes).toEqual([{ code: "WITH_PLAYER", vars: { name: first.propose!.name, share: first.price } }]);
    expect(first.price).toBeLessThanOrEqual(25);
    // The same request, not saved with proposals on, offers nobody: both must have said yes to proposals.
    const guest = await makeItHappen(intent, null, [venueA, venueB]);
    expect(guest.alternatives.some((x) => x.kind === "player")).toBe(false);
    const c = await user();
    expect((await makeItHappen(intent, c.id, [venueA, venueB])).alternatives.some((x) => x.kind === "player")).toBe(false);
    // A declared minor saving the same request is offered no player.
    const minor = await user(false);
    await savePlayIntent(minor.id, intent);
    expect((await makeItHappen(intent, minor.id, [venueA, venueB])).alternatives.some((x) => x.kind === "player")).toBe(false);
  });

  it("says plainly that nothing is close, and offers nothing invented", async () => {
    const found = await makeItHappen({ ...intentOn(5), area: "Emptyville" }, null, [venueA, venueB]);
    expect(found.nothing).toBe(true);
    expect(found.alternatives).toEqual([]);
  });

  it("offers no alternatives when the request found something", async () => {
    const found = await makeItHappen(intentOn(6), null, [venueA, venueB]);
    expect(found.courts.length).toBeGreaterThan(0);
    expect(found.nothing).toBe(false);
    expect(found.alternatives).toEqual([]);
  });
});
