import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

// A gateway's signed return, stood in for: the bill in the address is believed, and says what `paid` says.
let paid = true;
vi.mock("../src/lib/gateways", async (actual) => ({
  ...(await actual<typeof import("../src/lib/gateways")>()),
  allGateways: () => [
    {
      readRedirect: (q: URLSearchParams) => {
        const billId = q.get("bill");
        return billId ? { billId, verify: async () => ({ billId, paid, paidAt: null }) } : null;
      },
    },
  ],
}));
// Settling is the gateways' and payments' own tests': here the rows say what was settled.
vi.mock("../src/lib/payments", async (actual) => ({
  ...(await actual<typeof import("../src/lib/payments")>()),
  accountForBill: async () => ({}),
  settleBill: async () => null,
}));

import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import PaymentReturnPage from "../src/app/payments/return/page";

/**
 * Back from paying, no dead ends (customer friction): a paid booking says what
 * was booked, with its calendar, share and directions; a gift voucher not paid
 * goes back to the venue's gift page; and a paid entry fee, league fee or share
 * goes back to that tournament, league or game rather than the list.
 */

let n = 0;
let venueId: number;
let courtId: number;
let userId: number;
const date = addDays(todayISO(), 4);
const page = async (bill: string) => renderToStaticMarkup(await PaymentReturnPage({ searchParams: Promise.resolve({ bill }) }));
const db = () => getDb();

async function payment(purpose: string, status: "paid" | "pending", extra: Record<string, number> = {}): Promise<{ bill: string; id: number }> {
  const bill = `friction${++n}`;
  const cols = Object.keys(extra);
  const row = (await db()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, status, payer_name, payer_phone, purpose${cols.map((c) => `, ${c}`).join("")})
       VALUES ('billplz', ?, '', ?, 20, ?, 'Bala', '0123000111', ?${cols.map(() => ", ?").join("")}) RETURNING id`
    )
    .get(bill, venueId, status, purpose, ...cols.map((c) => extra[c]))) as { id: number };
  return { bill, id: row.id };
}

beforeAll(async () => {
  const v = await createVenue({ name: "SmashPoint", area: "PJ", address: "1 Jalan Gasing, Petaling Jaya", phone: "0377771234" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  const c = await createCourt({ venueId, name: "Court 3", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error("court");
  courtId = c.court.id;
  const u = await registerUser({ name: "Bala", email: "bala-friction@example.my", phone: "0123000111", password: "a long enough password" });
  if (!u.ok) throw new Error(u.error);
  userId = u.user.id;
});

afterEach(() => {
  paid = true;
});

describe("back from paying for a booking", () => {
  it("says what was booked, with Add to calendar, Share and Directions", async () => {
    const made = await createBooking({ courtId, date, hours: [18], name: "Bala", phone: "0123000111" });
    if (!made.ok) throw new Error(made.error);
    await db().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(made.booking.id);
    const { bill, id } = await payment("booking", "paid");
    await db().prepare("INSERT INTO online_payment_bookings (payment_id, booking_id) VALUES (?, ?)").run(id, made.booking.id);
    const html = await page(bill);
    expect(html).toContain("Payment received");
    const summary = /data-testid="return-summary">(.*?)<\/dl>/.exec(html)![1];
    expect(summary).toContain("SmashPoint");
    expect(summary).toContain("Court 3");
    expect(summary).toMatch(/6:00\s?PM – 7:00\s?PM/);
    const actions = /data-testid="booking-share-actions">(.*?)<\/div>/.exec(html)![1];
    expect(actions).toContain("https://calendar.google.com/calendar/render?");
    expect(actions).toContain("https://wa.me/?text=");
    expect(actions).toContain(".ics file");
    expect(actions).toContain(`https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent("1 Jalan Gasing, Petaling Jaya")}`);
  });
});

describe("a gift voucher not paid", () => {
  it("goes back to the venue's gift page to try again", async () => {
    paid = false;
    const { bill } = await payment("voucher", "pending");
    const html = await page(bill);
    expect(html).toContain("Nothing was charged");
    expect(/data-testid="gift-again"/.test(html)).toBe(true);
    expect(html).toContain(`href="/venue/${venueId}/gift"`);
  });
});

describe("a paid entry fee, league fee or share", () => {
  it("goes back to that tournament", async () => {
    const t = (await db()
      .prepare(
        "INSERT INTO tournaments (venue_id, name, sport, format, max_entries, starts_on, ends_on, start_min, end_min) VALUES (?, 'Open', 'badminton', 'knockout', 8, ?, ?, 540, 1080) RETURNING id"
      )
      .get(venueId, date, date)) as { id: number };
    const e = (await db().prepare("INSERT INTO tournament_entries (tournament_id, user_id, name) VALUES (?, ?, 'Bala') RETURNING id").get(t.id, userId)) as { id: number };
    const { bill } = await payment("entry", "paid", { tournament_entry_id: e.id });
    const html = await page(bill);
    expect(html).toContain(`href="/tournaments/${t.id}"`);
    expect(html).toContain("Back to the tournament");
  });

  it("goes back to that league", async () => {
    const l = (await db().prepare("INSERT INTO leagues (venue_id, name, sport) VALUES (?, 'Box', 'badminton') RETURNING id").get(venueId)) as { id: number };
    const s = (await db()
      .prepare("INSERT INTO league_seasons (league_id, number, starts_on, ends_on) VALUES (?, 1, ?, ?) RETURNING id")
      .get(l.id, date, addDays(date, 28))) as { id: number };
    const p = (await db().prepare("INSERT INTO league_players (league_id, user_id, name) VALUES (?, ?, 'Bala') RETURNING id").get(l.id, userId)) as { id: number };
    const place = (await db().prepare("INSERT INTO league_places (season_id, player_id, box_no) VALUES (?, ?, 1) RETURNING id").get(s.id, p.id)) as { id: number };
    const { bill } = await payment("league", "paid", { league_place_id: place.id });
    const html = await page(bill);
    expect(html).toContain(`href="/leagues/${l.id}"`);
    expect(html).toContain("Back to the league");
  });

  it("goes back to that game", async () => {
    const made = await createBooking({ courtId, date, hours: [20], name: "Host", phone: "0123000999" });
    if (!made.ok) throw new Error(made.error);
    const g = (await db()
      .prepare("INSERT INTO open_games (booking_id, host_id, spots, share) VALUES (?, ?, 2, 10) RETURNING id")
      .get(made.booking.id, userId)) as { id: number };
    const other = await registerUser({ name: "Mei", email: "mei-friction@example.my", phone: "0123000222", password: "a long enough password" });
    if (!other.ok) throw new Error(other.error);
    const gp = (await db()
      .prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, 'accepted') RETURNING id")
      .get(g.id, other.user.id)) as { id: number };
    const { bill } = await payment("share", "paid", { game_player_id: gp.id });
    const html = await page(bill);
    expect(html).toContain(`href="/games?game=${g.id}"`);
    expect(html).toContain("Back to the game");
  });
});

describe("not paid: an entry fee, league fee or share says so in its own words, and goes back to what it was for", () => {
  it("a share of a game not paid: back to that game, never the booking wording or My Booking", async () => {
    paid = false;
    const made = await createBooking({ courtId, date, hours: [21], name: "Host", phone: "0123000998" });
    if (!made.ok) throw new Error(made.error);
    const g = (await db()
      .prepare("INSERT INTO open_games (booking_id, host_id, spots, share) VALUES (?, ?, 2, 10) RETURNING id")
      .get(made.booking.id, userId)) as { id: number };
    const other = await registerUser({ name: "Siti", email: "siti-friction@example.my", phone: "0123000333", password: "a long enough password" });
    if (!other.ok) throw new Error(other.error);
    const gp = (await db()
      .prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, 'accepted') RETURNING id")
      .get(g.id, other.user.id)) as { id: number };
    const { bill } = await payment("share", "pending", { game_player_id: gp.id });
    const html = await page(bill);
    expect(html).toContain("Payment not completed");
    expect(html).toContain("Nothing was taken. Your share is not paid yet: try again from the game.");
    expect(html).toContain(`href="/games?game=${g.id}"`);
    expect(html).toContain("Back to the game");
    expect(html).not.toContain("Your booking still stands");
    expect(html).not.toContain("Go to My Booking");
  });

  it("an entry fee not heard yet: Check again, and back to the tournament", async () => {
    // The gateway says paid, but the payment is not settled yet: not known.
    const t = (await db()
      .prepare(
        "INSERT INTO tournaments (venue_id, name, sport, format, max_entries, starts_on, ends_on, start_min, end_min) VALUES (?, 'Cup', 'badminton', 'knockout', 8, ?, ?, 540, 1080) RETURNING id"
      )
      .get(venueId, date, date)) as { id: number };
    const e = (await db().prepare("INSERT INTO tournament_entries (tournament_id, user_id, name) VALUES (?, ?, 'Bala') RETURNING id").get(t.id, userId)) as { id: number };
    const { bill } = await payment("entry", "pending", { tournament_entry_id: e.id });
    const html = await page(bill);
    expect(html).toContain("We could not confirm that payment");
    expect(html).toContain('data-testid="check-again"');
    expect(html).toContain(`href="/tournaments/${t.id}"`);
    expect(html).not.toContain("Go to My Booking");
  });
});

describe("a share of a friend's booking (a split)", () => {
  async function split(hour: number): Promise<{ splitId: number; token: string }> {
    const made = await createBooking({ courtId, date, hours: [hour], name: "Host", phone: `01230007${hour}` });
    if (!made.ok) throw new Error(made.error);
    const token = `splittoken${hour}abcdefgh`;
    const row = (await db()
      .prepare("INSERT INTO booking_splits (booking_id, parts, share, token) VALUES (?, 2, 10, ?) RETURNING id")
      .get(made.booking.id, token)) as { id: number };
    return { splitId: row.id, token };
  }

  it("paid: says the share is paid, with no empty booking code, and goes back to its share page", async () => {
    const { splitId, token } = await split(9);
    const { bill } = await payment("split", "paid", { split_id: splitId });
    const html = await page(bill);
    expect(html).toContain("Your share is paid");
    expect(html).not.toContain("has been paid for .");
    expect(html).not.toContain("Show your booking code");
    expect(html).toContain(`href="/split/${token}"`);
    expect(html).toContain("See who has paid");
    expect(html).not.toContain("Go to My Booking");
  });

  it("not paid: says nothing was taken and offers to try again from the same share page", async () => {
    paid = false;
    const { splitId, token } = await split(10);
    const { bill } = await payment("split", "pending", { split_id: splitId });
    const html = await page(bill);
    expect(html).toContain("Payment not completed");
    expect(html).toContain("Nothing was taken. Your share is not paid yet: try again from the link you were sent.");
    expect(html).toContain(`href="/split/${token}"`);
    expect(html).toContain("Try paying your share again");
    expect(html).not.toContain("Your booking still stands");
    expect(html).not.toContain("Go to My Booking");
  });

  it("paid after every share was taken: owed back, and back to the share page", async () => {
    const { splitId, token } = await split(11);
    const { bill, id } = await payment("split", "paid", { split_id: splitId });
    await db().prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(id);
    const html = await page(bill);
    expect(html).toContain("Payment received, owed back");
    expect(html).not.toContain("Your share is paid");
    expect(html).toContain(`href="/split/${token}"`);
  });
});
