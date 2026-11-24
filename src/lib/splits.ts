import crypto from "crypto";
import { hoursOf } from "./interval";
import { getDb, withTransaction } from "./db";
import { creditReceipt } from "./documents";
import { findBooking, getBookingById, getCourt, getVenue } from "./store";
import type { Booking } from "./types";
import { roundMoney } from "./region";
import { isPastSlot } from "./time";
import { venueZoneOf } from "./zones";
import { MOST_GAME_PLAYERS, mostSplitParts } from "./court-activities";

/**
 * Splitting a booking's cost with friends, without accounts.
 *
 * The booker chooses how many ways (2 to 10, themselves included, or as many
 * as the activity's game takes: futsal 14, football 22; `mostSplitParts`)
 * and gets a link to send. Each friend who opens it pays one share to the venue online,
 * through the venue's own payment page, towards the booking (as players in
 * an open game do: `bookings.shares_paid`). The booker pays what is left, or
 * nothing once the shares cover it all.
 *
 * - Only an unpaid booking at a venue taking payment online, not already
 *   held for payment and not an open game, and only before it starts.
 * - The booking stays the booker's: until it is all paid they owe whatever is
 *   left, and the venue's cancellation rules apply to them.
 * - A share paid after every share is taken, after the booking was paid in
 *   full or cancelled, is owed back by the venue; so is every share if the
 *   booking is cancelled later. Each share has its own receipt.
 * - The booker, and only the booker, sees who paid each share: the name the
 *   friend gave when paying, never their number or email (`sharesOf`).
 */

/** The most ways any booking can be split; each activity's own limit is `mostSplitParts`. */
export const MAX_PARTS = MOST_GAME_PLAYERS;

/** What erasure and retention leave of a payer's name (lib/privacy.ts `ANONYMOUS`; not imported, as privacy.ts reaches this module). */
const ERASED_NAME = "(removed)";

/** One friend's share as the booker sees it: paid, by the name the friend gave (null once erased), or not yet. */
export type ShareState = { paid: true; name: string | null } | { paid: false };

export interface Split {
  id: number;
  bookingId: number;
  parts: number;
  share: number;
  token: string;
  /** Friends' shares paid so far. */
  paid: number;
}

export interface SplitView extends Split {
  code: string;
  venueId: number;
  venueName: string;
  courtName: string;
  date: string;
  startHour: number;
  endHour: number;
  total: number;
  /** The booker's first name, as friends see it. */
  host: string;
  /** Why a friend cannot pay now, if they cannot. */
  closed: "paid" | "cancelled" | "withdrawn" | "started" | "full" | null;
}

export function splitPath(token: string): string {
  return `/split/${token}`;
}

async function paidShares(splitId: number): Promise<number> {
  const r = (await getDb()
    .prepare("SELECT COUNT(*) AS n FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0")
    .get(splitId)) as { n: number | string };
  return Number(r.n);
}

type Result = { ok: true; split: Split } | { ok: false; error: string; status: number };

/**
 * Why a booking cannot be split now, if it cannot: the splits' own rules, shared with an opponent who pays half the
 * court (lib/opponents.ts), which says each in its own words. `opponent`: the booking is looking for, or has, an opposing
 * team who pays half of it, which is its split (asked only of the booker's own split).
 */
export type SplitBar = "cancelled" | "paid" | "held" | "nothing" | "started" | "offline" | "game" | "opponent";

const BAR_TEXT: Record<SplitBar, string> = {
  cancelled: "That booking was cancelled.",
  paid: "That booking is paid already.",
  held: "This venue holds a booking only until it is paid: pay it first, then settle up with your friends.",
  nothing: "There is nothing to split.",
  started: "That booking has started.",
  offline: "This venue does not take payment online, so friends cannot pay their share here.",
  game: "This booking is an open game: players pay their share there.",
  opponent: "This booking is looking for an opposing team who pays half: their share is made when you accept them.",
};

type Splittable = Pick<Booking, "id" | "courtId" | "status" | "paymentStatus" | "holdUntil" | "totalPrice" | "date" | "startHour">;

export async function splitBar(booking: Splittable, opts: { forOpponent?: boolean } = {}): Promise<SplitBar | null> {
  if (booking.status !== "confirmed") return "cancelled";
  if (booking.paymentStatus === "paid") return "paid";
  if (booking.holdUntil) return "held";
  if (booking.totalPrice <= 0) return "nothing";
  const db = getDb();
  const court = (await getCourt(booking.courtId))!;
  const venueRow = (await db.prepare("SELECT time_zone, lat, lng FROM venues WHERE id = ?").get(court.venueId)) as {
    time_zone: string | null;
    lat: number | null;
    lng: number | null;
  };
  if (isPastSlot(booking.date, booking.startHour, venueZoneOf(venueRow))) return "started";
  const { takesPaymentOnline } = await import("./payments");
  if (!(await takesPaymentOnline(court.venueId))) return "offline";
  const game = await db.prepare("SELECT 1 FROM open_games WHERE booking_id = ? AND status <> 'cancelled'").get(booking.id);
  if (game) return "game";
  if (!opts.forOpponent && (await db.prepare("SELECT 1 FROM opponent_listings WHERE booking_id = ? AND money = 'half' AND status IN ('open', 'matched')").get(booking.id)))
    return "opponent";
  return null;
}

/** The booker, with their code and number, splitting it `parts` ways. Changing the number is allowed until a friend has paid. */
export async function splitBooking(code: string, phone: string, parts: unknown): Promise<Result> {
  if (!Number.isInteger(parts) || (parts as number) < 2 || (parts as number) > MAX_PARTS)
    return { ok: false, error: `Split it 2 to ${MAX_PARTS} ways, yourself included.`, status: 400 };
  const booking = await findBooking(code, phone);
  if (!booking) return { ok: false, error: "Booking not found.", status: 404 };
  // Ten ways, or as many as the activity's game takes.
  const most = mostSplitParts(booking.sport);
  if ((parts as number) > most) return { ok: false, error: `Split it 2 to ${most} ways, yourself included.`, status: 400 };
  return splitOf(booking, parts as number);
}

/**
 * The opposing captain's half of a booking whose booker accepted them (lib/opponents.ts): the booking split two ways
 * through the same rules and the same lock as a booker's own split, the share half of what is left to pay. Its link is
 * the opposing captain's to pay, online, to the venue.
 */
export async function splitForOpponent(bookingId: number): Promise<Result | { ok: false; bar: SplitBar; error: string; status: number }> {
  const booking = await getBookingById(bookingId);
  if (!booking) return { ok: false, error: "Booking not found.", status: 404 };
  return splitOf(booking, 2, { forOpponent: true });
}

async function splitOf(booking: Booking, parts: number, opts: { forOpponent?: boolean } = {}): Promise<Result | { ok: false; bar: SplitBar; error: string; status: number }> {
  const bar = await splitBar(booking, opts);
  if (bar) return { ok: false, bar, error: BAR_TEXT[bar], status: 409 };
  const db = getDb();

  // Decided under the booking's lock, as a friend's share is counted under it (`countSplitShare` writes the
  // booking): two splits at once make one split, and the shares never change once a friend has paid, or while
  // one is paying (the amount on their payment page was worked out from the share as it was).
  const refused = await withTransaction(async (): Promise<Result | { ok: false; bar: SplitBar; error: string; status: number } | null> => {
    const b = (await db
      .prepare("SELECT status, payment_status, (total_price - shares_paid)::float AS left FROM bookings WHERE id = ? FOR UPDATE")
      .get(booking.id)) as { status: string; payment_status: string; left: number };
    if (b.status !== "confirmed") return { ok: false, bar: "cancelled", error: BAR_TEXT.cancelled, status: 409 };
    if (b.payment_status === "paid") return { ok: false, bar: "paid", error: BAR_TEXT.paid, status: 409 };
    // Each friend's share, rounded down to the cent; the booker's part takes the rest.
    const share = Math.floor((Number(b.left) / parts) * 100) / 100;
    if (share <= 0) return { ok: false, bar: "nothing", error: BAR_TEXT.nothing, status: 409 };
    // The split still open, if any: a closed one (an opposing team's half after a withdrawal) is never opened again, so a
    // payment still to land on it can never count towards a new split's shares (it is owed back, `countSplitShare`).
    const existing = (await db.prepare("SELECT id FROM booking_splits WHERE booking_id = ? AND closed_at IS NULL FOR UPDATE").get(booking.id)) as
      | { id: number }
      | undefined;
    if (existing) {
      if ((await paidShares(existing.id)) > 0) return { ok: false, error: "A friend has paid already, so the split stays as it is.", status: 409 };
      const paying = await db
        .prepare(
          `SELECT 1 FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'pending' AND created_at > datetime('now', '-24 hours')`
        )
        .get(existing.id);
      if (paying) return { ok: false, error: "A friend is paying their share now, so the split stays as it is until that payment is settled.", status: 409 };
      await db.prepare("UPDATE booking_splits SET parts = ?, share = ? WHERE id = ?").run(parts, share, existing.id);
    } else {
      await db
        .prepare("INSERT INTO booking_splits (booking_id, parts, share, token) VALUES (?, ?, ?, ?) ON CONFLICT (booking_id) WHERE closed_at IS NULL DO NOTHING")
        .run(booking.id, parts, share, crypto.randomBytes(18).toString("base64url"));
    }
    return null;
  });
  if (refused) return refused;
  return { ok: true, split: (await splitFor(booking.id))! };
}

/**
 * A split no longer asked for (the opposing captain's half, once either side withdrew; lib/opponents.ts): closed, so its
 * link takes no payment and a share arriving later is owed back; each share already paid is owed back by the venue now
 * (on its list of refunds, its receipt credited) and the booking owes it again. Returns what is owed back.
 */
export async function closeSplit(splitId: number): Promise<number> {
  const db = getDb();
  const split = (await db.prepare("UPDATE booking_splits SET closed_at = datetime('now') WHERE id = ? AND closed_at IS NULL RETURNING booking_id").get(splitId)) as
    | { booking_id: number }
    | undefined;
  if (!split) return 0;
  const repaid = (await db
    .prepare(
      `UPDATE online_payments SET refund_due = amount
        WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0 RETURNING id, amount::float AS amount`
    )
    .all(splitId)) as { id: number; amount: number }[];
  const total = Math.round(repaid.reduce((sum, r) => sum + Number(r.amount), 0) * 100) / 100;
  if (total > 0) {
    const { unpayShare } = await import("./games");
    await unpayShare(split.booking_id, total);
  }
  for (const p of repaid) await creditReceipt(`payment:${p.id}`, "receipt.why.refunded");
  return total;
}

export async function splitFor(bookingId: number): Promise<Split | null> {
  const r = (await getDb().prepare("SELECT * FROM booking_splits WHERE booking_id = ? AND closed_at IS NULL").get(bookingId)) as
    | { id: number; booking_id: number; parts: number; share: number | string; token: string }
    | undefined;
  return r ? { id: r.id, bookingId: r.booking_id, parts: r.parts, share: Number(r.share), token: r.token, paid: await paidShares(r.id) } : null;
}

/**
 * Each friend's share as the booker sees it, those paid first in the order
 * they were paid: who paid it, by the name they typed on the booker's link,
 * or not yet paid. Never a payer's number or email. A share owed back (it
 * came after every share was taken) is not one of them, as it is not counted.
 */
export async function sharesOf(split: Pick<Split, "id" | "parts">): Promise<ShareState[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT payer_name FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0
        ORDER BY paid_at, id`
    )
    .all(split.id)) as { payer_name: string | null }[];
  const friends = Math.max(0, split.parts - 1);
  const paid: ShareState[] = rows.slice(0, friends).map((r) => {
    const name = r.payer_name?.trim() ?? "";
    return { paid: true, name: name === "" || name === ERASED_NAME ? null : name };
  });
  return [...paid, ...Array.from({ length: friends - paid.length }, (): ShareState => ({ paid: false }))];
}

/**
 * The booker's own split, by their code and number (the proof `splitBooking` asks), with who paid each share; null if not
 * split. `{ waits: "opponent" }` while the booking is listed, or matched, with an opposing team paying half
 * (lib/opponents.ts): their share is theirs, never a link for the booker's friends, and the booker's own split waits (B85).
 */
export async function bookerSplit(code: string, phone: string): Promise<{ split: Split; shares: ShareState[] } | { waits: "opponent" } | null> {
  const booking = await findBooking(code, phone);
  if (!booking) return null;
  if (await getDb().prepare("SELECT 1 FROM opponent_listings WHERE booking_id = ? AND money = 'half' AND status IN ('open', 'matched')").get(booking.id))
    return { waits: "opponent" };
  const split = await splitFor(booking.id);
  return split ? { split, shares: await sharesOf(split) } : null;
}

/** What a friend sees at the link. */
export async function splitByToken(token: string): Promise<SplitView | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const db = getDb();
  const r = (await db
    .prepare(
      `SELECT s.*, b.code, b.date, b.start_min, b.end_min, b.name, b.status, b.payment_status, b.total_price::float AS total,
              c.name AS court, v.id AS venue_id, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM booking_splits s JOIN bookings b ON b.id = s.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE s.token = ?`
    )
    .get(token)) as
    | {
        id: number;
        booking_id: number;
        parts: number;
        share: number | string;
        token: string;
        code: string;
        date: string;
        start_min: number;
        end_min: number;
        name: string;
        status: string;
        payment_status: string;
        closed_at: string | null;
        total: number;
        court: string;
        venue_id: number;
        venue: string;
        time_zone: string | null;
        lat: number | null;
        lng: number | null;
      }
    | undefined;
  if (!r) return null;
  const paid = await paidShares(r.id);
  const closed: SplitView["closed"] =
    r.status !== "confirmed"
      ? "cancelled"
      : r.closed_at
        ? "withdrawn"
        : r.payment_status === "paid"
        ? "paid"
        : isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r))
          ? "started"
          : paid >= r.parts - 1
            ? "full"
            : null;
  return {
    id: r.id,
    bookingId: r.booking_id,
    parts: r.parts,
    share: Number(r.share),
    token: r.token,
    paid,
    code: r.code,
    venueId: r.venue_id,
    venueName: r.venue,
    courtName: r.court,
    date: r.date,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    total: r.total,
    host: r.name.trim().split(/\s+/)[0],
    closed,
  };
}

/**
 * A friend's share arrived (lib/payments.ts calls this once, inside its
 * claim): counted towards the booking while a share is still open and the
 * booking unpaid; owed back otherwise. True when counted.
 */
export async function countSplitShare(paymentId: number, splitId: number, amount: number): Promise<boolean> {
  const db = getDb();
  const s = (await db
    .prepare(
      `SELECT s.parts, s.closed_at, b.id AS booking_id, b.status, b.payment_status, b.total_price::float AS total, b.shares_paid::float AS shares_paid
         FROM booking_splits s JOIN bookings b ON b.id = s.booking_id WHERE s.id = ?`
    )
    .get(splitId)) as { parts: number; closed_at: string | null; booking_id: number; status: string; payment_status: string; total: number; shares_paid: number } | undefined;
  const others = s
    ? Number(
        ((await db
          .prepare("SELECT COUNT(*) AS n FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0 AND id <> ?")
          .get(splitId, paymentId)) as { n: number | string }).n
      )
    : 0;
  if (!s || s.closed_at || s.status !== "confirmed" || s.payment_status === "paid" || others >= s.parts - 1) {
    await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(paymentId);
    return false;
  }
  const sharesPaid = roundMoney(s.shares_paid + amount);
  await db.prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(sharesPaid, s.booking_id);
  if (sharesPaid >= s.total)
    await db.prepare("UPDATE bookings SET payment_status = 'paid', paid_at = datetime('now'), paid_via = 'online' WHERE id = ?").run(s.booking_id);
  return true;
}

/**
 * The booking was cancelled: each friend's share is owed back, at the same
 * `share` as the booker's payment (all of it, or what is left after the
 * venue's late-cancellation fee), and its receipt credited for that much.
 */
export async function splitCancelled(bookingId: number, share = 1): Promise<void> {
  if (share <= 0) return;
  const db = getDb();
  const paid = (await db
    .prepare(
      `UPDATE online_payments SET refund_due = ROUND(amount * ${Number(share)}, 2)
        WHERE purpose = 'split' AND status = 'paid' AND refund_due = 0
          AND split_id IN (SELECT id FROM booking_splits WHERE booking_id = ?) RETURNING id`
    )
    .all(bookingId)) as { id: number }[];
  for (const p of paid) await creditReceipt(`payment:${p.id}`, share < 1 ? "receipt.why.lateCancelled" : "receipt.why.cancelled", share);
}

export async function venueOfSplit(token: string): Promise<{ venueId: number; venueName: string } | null> {
  const v = await splitByToken(token);
  if (!v) return null;
  const venue = await getVenue(v.venueId);
  return venue ? { venueId: venue.id, venueName: venue.name } : null;
}
