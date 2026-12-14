import { activityName } from "./activity-registry";
import { getDb } from "./db";
import { creditReceipt, documentFor, issueReceipt } from "./documents";
import { formatMinute } from "./interval";
import { creditScope } from "./mode";
import { roundMoney } from "./region";
import { said, withPhrase } from "./staff-text";
import { PAID_VIA_LABELS, type CounterMethod } from "./types";

/**
 * Time added at the desk to a booking already paid in full (docs/features/venue-operations.md#more-time-on-a-booking;
 * decided 22 November 2026). The booking is extended by `extendBooking` (lib/store.ts) as any booking is, under the
 * claims; its own price and receipt stay as they were sold, and the time added is sold on a receipt of its own
 * (`booking-extension:<id>`), taken by the counter method staff said, as a dearer coach's difference is
 * (lib/lesson-coaches.ts). One row of `booking_extensions` per extension (migration 0360).
 *
 * Cancelled later, it goes back with the booking by the rules of the booking's own counter payment (ADR 0074, ADR 0075):
 * its receipt credited by the same share (`extensionsCancelled`), and the money handed back at the desk as a payout
 * naming it (`payOutExtensions`) or written down as owed back at the counter (`oweExtensions`), each by the method it
 * was taken, so the till, the credit note and the cash-up agree.
 */

/** The receipt an extension is sold on. */
export const extensionSource = (id: number): string => `booking-extension:${id}`;

/** An extension paid for, as the day list and the figures show it. */
export interface ExtensionPaid {
  id: number;
  minutes: number;
  amount: number;
  via: CounterMethod;
  /** Its receipt's number, once written. */
  receipt: string | null;
}

interface ExtensionRow {
  id: number;
  booking_id: number;
  venue_id: number;
  minutes: number;
  amount: number;
  paid_via: CounterMethod | null;
  paid_at: unknown;
}

const SELECT = "SELECT id, booking_id, venue_id, minutes, amount::float AS amount, paid_via, paid_at FROM booking_extensions";

async function paidOn(bookingId: number): Promise<ExtensionRow[]> {
  return (await getDb().prepare(`${SELECT} WHERE booking_id = ? AND amount > 0 ORDER BY id`).all(bookingId)) as ExtensionRow[];
}

/** Each booking's extensions paid for, oldest first: in the day list and its figures (collected once taken). */
export async function extensionsPaidFor(bookingIds: number[]): Promise<Map<number, ExtensionPaid[]>> {
  const out = new Map<number, ExtensionPaid[]>();
  if (bookingIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT e.id, e.booking_id, e.minutes, e.amount::float AS amount, e.paid_via, r.number
         FROM booking_extensions e LEFT JOIN receipts r ON r.kind = 'receipt' AND r.source = 'booking-extension:' || e.id
        WHERE e.booking_id IN (${bookingIds.map(() => "?").join(",")}) AND e.amount > 0 ORDER BY e.id`
    )
    .all(...bookingIds)) as { id: number; booking_id: number; minutes: number; amount: number; paid_via: CounterMethod; number: string | null }[];
  for (const r of rows)
    out.set(r.booking_id, [
      ...(out.get(r.booking_id) ?? []),
      { id: r.id, minutes: Number(r.minutes), amount: Number(r.amount), via: r.paid_via, receipt: r.number ?? null },
    ]);
  return out;
}

/** The minutes added to a booking after it was paid: its own receipt keeps the time it was sold for (lib/documents.ts `bookingSale`). */
export async function minutesAddedAfterPaying(bookingId: number): Promise<number> {
  const row = (await getDb().prepare("SELECT COALESCE(SUM(minutes), 0)::int AS n FROM booking_extensions WHERE booking_id = ?").get(bookingId)) as
    | { n: number }
    | undefined;
  return Number(row?.n ?? 0);
}

/**
 * In the extension's transaction, under the booking's row lock: the time added recorded, and what it cost with the method
 * staff said (nought, and no method, where it was free). Returns the extension's id.
 */
export async function recordExtension(e: {
  bookingId: number;
  venueId: number;
  minutes: number;
  fromEnd: number;
  amount: number;
  /** Of `amount`, the court's lights for the time added, and from what time of day they are charged (migration 0403). */
  lights?: number;
  lightsFromMin?: number | null;
  via: CounterMethod | null;
  staff: { id: number | null; name: string };
}): Promise<number> {
  const lights = Math.min(e.amount, Math.max(0, e.lights ?? 0));
  const row = (await getDb()
    .prepare(
      `INSERT INTO booking_extensions (booking_id, venue_id, minutes, from_end_min, to_end_min, amount, paid_via, admin_id, admin_name, lights_fee, lights_from_min)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    )
    .get(
      e.bookingId,
      e.venueId,
      e.minutes,
      e.fromEnd,
      e.fromEnd + e.minutes,
      e.amount,
      e.amount > 0 ? e.via : null,
      e.staff.id,
      e.staff.name,
      lights,
      lights > 0 ? (e.lightsFromMin ?? null) : null
    )) as { id: number };
  return Number(row.id);
}

/**
 * The receipt of an extension paid for, once: what the time added cost, by the method staff said, filed under the
 * booking's own heading in the sales journal (lib/accounting.ts `categoryOf`). Null for a free one.
 */
export async function receiptExtension(extensionId: number): Promise<{ number: string; ref: string } | null> {
  const e = (await getDb()
    .prepare(
      `SELECT e.amount::float AS amount, e.lights_fee::float AS lights, e.lights_from_min, e.paid_via, e.from_end_min, e.to_end_min,
              b.code, b.date, b.sport, b.user_id, b.name, b.phone, c.name AS court, c.venue_id
         FROM booking_extensions e JOIN bookings b ON b.id = e.booking_id JOIN courts c ON c.id = b.court_id WHERE e.id = ?`
    )
    .get(extensionId)) as
    | {
        amount: number;
        lights: number;
        lights_from_min: number | null;
        paid_via: CounterMethod | null;
        from_end_min: number;
        to_end_min: number;
        code: string;
        date: string;
        sport: string;
        user_id: number | null;
        name: string;
        phone: string;
        court: string;
        venue_id: number;
      }
    | undefined;
  if (!e || Number(e.amount) <= 0 || !e.paid_via) return null;
  const already = await documentFor(extensionSource(extensionId));
  const doc =
    already ??
    (await issueReceipt({
      source: extensionSource(extensionId),
      venueId: e.venue_id,
      userId: e.user_id,
      name: e.name,
      phone: e.phone,
      // The court time, and its lights as a line of their own (in the reader's language: lib/receipts.ts), as the booking's receipt shows them.
      lines: [
        {
          description: `${e.court} (${activityName(e.sport)}), ${e.date} ${formatMinute(e.from_end_min)}–${formatMinute(e.to_end_min)}: time added to ${e.code}`,
          amount: roundMoney(Number(e.amount) - Number(e.lights ?? 0)),
        },
        ...(Number(e.lights ?? 0) > 0
          ? [
              {
                description: e.lights_from_min !== null ? `Lights from ${formatMinute(e.lights_from_min)}` : "Lights",
                amount: roundMoney(Number(e.lights)),
                // Unknown (an extension recorded before its time was kept): plain *Lights*, never a time made up (lib/receipts.ts).
                lights: { fromMin: e.lights_from_min === null ? null : Number(e.lights_from_min) },
              },
            ]
          : []),
      ].filter((l) => l.amount > 0),
      paidVia: PAID_VIA_LABELS[e.paid_via],
      taxable: true,
      note: `Booking ${e.code}`,
    }));
  return doc ? { number: doc.number, ref: doc.ref } : null;
}

/** The credit note an extension's receipt was credited on, where it has been. */
async function creditNoteOf(extensionId: number): Promise<number | null> {
  const row = (await getDb()
    .prepare(
      `SELECT n.id FROM receipts r JOIN receipts n ON n.kind = 'credit_note' AND n.credits_id = r.id
        WHERE r.kind = 'receipt' AND r.source = ? ORDER BY n.id LIMIT 1`
    )
    .get(extensionSource(extensionId))) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

/**
 * What cancelling the booking gives back of its extensions (before the venue's late share): the money taken for each, as
 * the booking's own counter payment goes back. Nothing for a booking without one.
 */
export async function extensionsToGiveBack(bookingId: number): Promise<{ amount: number; earliestPaidAt: string | null }> {
  const rows = await paidOn(bookingId);
  const amount = roundMoney(rows.reduce((sum, r) => sum + Number(r.amount), 0));
  const at = rows.map((r) => (r.paid_at instanceof Date ? r.paid_at.toISOString() : String(r.paid_at)));
  return { amount, earliestPaidAt: at.sort()[0] ?? null };
}

/**
 * The booking cancelled, `share` of it given back (lib/store.ts `refundBooking`): each extension's receipt credited by
 * the same share, as the booking's is, on a credit note of its own; said given back as stored credit where staff chose so
 * (`via`). The money itself goes back by `payOutExtensions` or `oweExtensions`.
 */
export async function extensionsCancelled(bookingId: number, share: number, via?: string): Promise<void> {
  if (share <= 0) return;
  const why = share < 1 ? "receipt.why.lateCancelled" : "receipt.why.cancelled";
  for (const e of await paidOn(bookingId)) await creditReceipt(extensionSource(e.id), why, share, undefined, via);
}

/**
 * In a cancellation's transaction where nobody stands at the till (the customer's own, the venue's closures, outages,
 * rain-outs and API; ADR 0074): each extension's money, less the venue's late share (`share`), written down as owed back at
 * the counter by the method it was taken, a row of its own (`counter_refunds_owed.extension_id`). Once each.
 */
export async function oweExtensions(bookingId: number, share: number, cause: string): Promise<void> {
  for (const e of await paidOn(bookingId)) {
    const amount = roundMoney(Number(e.amount) * Math.min(1, share));
    if (amount <= 0) continue;
    await getDb()
      .prepare(
        `INSERT INTO counter_refunds_owed (venue_id, booking_id, amount, via, cause, extension_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`
      )
      .run(e.venue_id, bookingId, amount, e.paid_via, cause, e.id);
  }
}

/** Who settles: recorded with each payout or credit. */
export interface SettlingStaff {
  id: number | null;
  name: string;
}

async function giveAsCredit(bookingId: number, amount: number, staff: SettlingStaff): Promise<void> {
  const db = getDb();
  const b = (await db.prepare("SELECT b.code, b.user_id, c.venue_id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?").get(bookingId)) as {
    code: string;
    user_id: number | null;
    venue_id: number;
  };
  if (b.user_id === null) throw new Error("credit without an account");
  await db
    .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id, admin_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(b.user_id, amount, ...withPhrase(said("srv.wallet.refund", { code: b.code })), bookingId, creditScope() === "venue" ? b.venue_id : null, staff.id);
}

async function payOut(e: { id: number; venueId: number; bookingId: number; amount: number; via: CounterMethod | null }, keptPercent: number | null, staff: SettlingStaff): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name, extension_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(e.venueId, e.bookingId, await creditNoteOf(e.id), e.amount, e.via, keptPercent, staff.id, staff.name, e.id);
}

/**
 * Staff cancelling the booking at the desk (lib/counter-refunds.ts `staffCancel`), after its receipts were credited: each
 * extension's money, less the venue's late share, handed back by the method it was taken (a payout naming the extension
 * and its credit note, for the till), or given as stored credit where staff chose so. Returns what went back.
 */
export async function payOutExtensions(
  bookingId: number,
  outcome: "back" | "credit" | "keep",
  share: number,
  keptPercent: number | null,
  staff: SettlingStaff
): Promise<{ paidOut: number; credited: number }> {
  let paidOut = 0;
  let credited = 0;
  for (const e of await paidOn(bookingId)) {
    const amount = roundMoney(Number(e.amount) * Math.min(1, share));
    if (amount <= 0) continue;
    if (outcome === "credit") {
      await giveAsCredit(bookingId, amount, staff);
      credited += amount;
    } else {
      await payOut({ id: e.id, venueId: e.venue_id, bookingId, amount, via: e.paid_via }, keptPercent, staff);
      paidOut += amount;
    }
  }
  return { paidOut: roundMoney(paidOut), credited: roundMoney(credited) };
}

/**
 * An extension's money owed back (`oweExtensions`), settled by staff in the claiming transaction: handed back (a payout
 * naming it, on the credit note written when the booking was cancelled; by `via` where the customer agreed to another way)
 * or given as stored credit on the account the booking was made from. The credit note is never rewritten.
 */
export async function settleExtensionOwed(
  owed: { id: number; bookingId: number; amount: number },
  outcome: "back" | "credit",
  staff: SettlingStaff,
  via: CounterMethod | null
): Promise<{ paidOut?: { amount: number; via: CounterMethod | null }; credited?: number }> {
  const row = (await getDb().prepare(`${SELECT} WHERE id = (SELECT extension_id FROM counter_refunds_owed WHERE id = ?)`).get(owed.id)) as ExtensionRow | undefined;
  if (!row) throw new Error("extension row missing");
  if (outcome === "credit") {
    await giveAsCredit(owed.bookingId, owed.amount, staff);
    return { credited: owed.amount };
  }
  const late = (await getDb().prepare("SELECT late_cancelled, late_kept_percent FROM bookings WHERE id = ?").get(owed.bookingId)) as
    | { late_cancelled: number; late_kept_percent: number | null }
    | undefined;
  await payOut({ id: row.id, venueId: row.venue_id, bookingId: owed.bookingId, amount: owed.amount, via }, late?.late_cancelled === 1 ? late.late_kept_percent : null, staff);
  return { paidOut: { amount: owed.amount, via } };
}

/**
 * What the sales journal holds, net, of each booking's extensions, by the method each was taken: their receipts less the
 * credit notes on them. For the period report (lib/reports.ts `bookingMoney`), so it agrees with the journal.
 */
export async function extensionNetFor(bookingIds: number[]): Promise<Map<number, { via: string; net: number }[]>> {
  const out = new Map<number, { via: string; net: number }[]>();
  if (bookingIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT e.booking_id, e.paid_via, (r.total - COALESCE((SELECT SUM(n.total) FROM receipts n WHERE n.kind = 'credit_note' AND n.credits_id = r.id), 0))::float AS net
         FROM booking_extensions e JOIN receipts r ON r.kind = 'receipt' AND r.source = 'booking-extension:' || e.id
        WHERE e.booking_id IN (${bookingIds.map(() => "?").join(",")}) ORDER BY e.id`
    )
    .all(...bookingIds)) as { booking_id: number; paid_via: string; net: number }[];
  for (const r of rows) out.set(r.booking_id, [...(out.get(r.booking_id) ?? []), { via: r.paid_via, net: Number(r.net) }]);
  return out;
}

/** The booking an extension's receipt was written for (lib/accounting.ts, lib/receipt-names.ts). */
export const BOOKING_OF_EXTENSION_SQL = "SELECT booking_id AS id FROM booking_extensions WHERE id = ?";
