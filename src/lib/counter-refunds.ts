import { logAction } from "./activity";
import { getDb, withTransaction } from "./db";
import { creditBooking, creditBookingMove, documentRef } from "./documents";
import { receiptPath } from "./receipts";
import { feePayoutsOn } from "./entry-fee-refunds";
import { creditScope } from "./mode";
import { money, roundMoney } from "./region";
import { said, withPhrase } from "./staff-text";
import { addDays, formatHour, isPastSlot, isWithinCancelWindow, localDateOf, todayISO } from "./time";
import { extensionsToGiveBack, oweExtensions, payOutExtensions, settleExtensionOwed } from "./booking-extensions";
import { addonPurchasesToGiveBack, oweAddonPurchases, payOutAddonPurchases, settleAddonPurchaseOwed } from "./addon-purchases";
import { bookingCancelTerms } from "./cancel-policy";
import { policyRefusal } from "./policy-overrides";
import type { StaffRole } from "./roles";
import { COUNTER_METHODS, PAID_VIA_LABELS, type Booking, type CounterMethod, type PaidVia, type Refusal } from "./types";
import {
  accessGivenTo,
  adminCancelBooking,
  customerCancelCheck,
  depositGone,
  findBooking,
  findBookingByCode,
  getCourt,
  hasOpenHire,
  paidPartLeft,
  userBooking,
  venueHours,
  type AccessGiven,
  type CancelResult,
  type StaffCancelSettlement,
} from "./store";

/**
 * Staff cancelling a booking that was paid (X1-1, X1-10;
 * docs/features/payments-and-credit.md#cancelling-a-booking-paid-at-the-counter).
 *
 * Before anything is done staff see what was paid towards it and how, and the
 * venue's terms as a customer cancelling would meet them (lib/cancel-policy.ts:
 * free up to the cutoff; past it, the venue's late share where it keeps one).
 * Then they choose how it is settled:
 *
 * - `back`: the way it was paid. A counter payment (cash, QR, transfer, card)
 *   is handed back at the counter and written down as paid out, by whom and on
 *   which credit note (`counter_payouts`, listed for the till); credit goes
 *   back to credit, a pass to the pass, and money paid online is owed back on
 *   the payment, as every staff cancellation already did.
 * - `credit`: a counter payment given as stored credit instead, to the
 *   booking's own account (`wallet_entries`, with the booking and the member
 *   of staff); the credit note says it went back as stored credit.
 * - `keep`: the venue's late share kept, the rest going back the way it was
 *   paid, only where the booking is past the venue's cutoff and the venue
 *   keeps a share of late cancellations.
 *
 * It is the same cancellation and the same refund as before (lib/store.ts
 * `adminCancelBooking`, `refundBooking`): the outcome only says what share
 * goes back and records where it went. A counter payment taken on an earlier
 * day is given back by a manager only, as *Mark unpaid* is.
 */

export const CANCEL_OUTCOMES = ["back", "credit", "keep"] as const;
export type CancelOutcome = (typeof CANCEL_OUTCOMES)[number];
export const isCancelOutcome = (v: unknown): v is CancelOutcome => typeof v === "string" && (CANCEL_OUTCOMES as readonly string[]).includes(v);

/** How the customer's own payment on a booking was made, as it decides how it can go back. */
export type PaidHowKind = "none" | "counter" | "online" | "credit" | "pass" | "account";

export interface StaffCancelOption {
  outcome: CancelOutcome;
  /** What goes back, in all (the customer's own payment and any deposit paid online). */
  refund: number;
  /** What the venue keeps. */
  kept: number;
}

/** What cancelling a booking would do, shown to staff before they choose. */
export interface StaffCancelPreview {
  code: string;
  name: string;
  date: string;
  startHour: number;
  endHour: number;
  seriesCode: string | null;
  /** The customer's own payment towards it as it stands (places taken off since excluded); 0 when unpaid. */
  paid: number;
  paidVia: PaidVia | null;
  paidAt: string | null;
  how: PaidHowKind;
  /** A deposit paid online to hold it: goes back online, whatever is chosen (less the venue's share on `keep`). */
  deposit: number;
  /** Paid at the counter before a share it counted on was handed back (lib/games.ts `unpayShare`): goes back with it at the counter (or as credit), less the venue's share on `keep`. */
  counterPart: number;
  /**
   * Taken at the counter for time added after it was paid, on receipts of their own (lib/booking-extensions.ts): goes back
   * with it, each by the method it was taken (or as stored credit on `credit`), less the venue's share on `keep`.
   */
  extensions: number;
  /**
   * Extras added after booking and taken at the counter, on receipts of their own (lib/addon-purchases.ts): go back with
   * it, each by the method it was taken (or as stored credit on `credit`); the customer's less the venue's share on
   * `keep`, a player's in full.
   */
  extras: number;
  /** Past the venue's free-cancellation cutoff. */
  late: boolean;
  cutoffHours: number;
  /** The share the venue keeps of a late cancellation, where it keeps one and the booking is late; else null. */
  keptPercent: number | null;
  /** The ways it can be settled; with nothing paid, only `back` (nothing to give back). */
  options: StaffCancelOption[];
  /** A counter payment taken on an earlier day: only a manager gives it back. */
  managerOnly: boolean;
  /** Kit on hire is still out: it is taken back before the booking can be cancelled. */
  kitOut: boolean;
  /** Made from a customer's account: only then can a counter payment be given back as stored credit. */
  account: boolean;
  /** Whose terms `late`, `cutoffHours` and `keptPercent` are: the ones the booking was sold on, or (made before they were kept) the venue's current ones (ADR 0069). */
  terms: "booked" | "current";
  /** The digest of the terms the customer was shown when they booked, where kept. */
  termsVersion: string | null;
  /** What the customer has been given short of playing: nothing, a door code shown, their own check-in, or staff-verified attendance (ADR 0069, DEC-45). Staff decide the money; `back` is the explicit exception. */
  access: AccessGiven;
}

/** Refusals, in English as sent; staff screens say them in their language (lib/staff-i18n/refusals.ts). */
export const COUNTER_REFUSALS = {
  notOffered: "That way of settling is not offered for this booking. Look at it again.",
  changed: "What was paid on this booking, or the venue's terms, changed since you looked. Look at it again.",
  manager: "The front desk can only give back a counter payment taken today. Ask a manager.",
  noAccount: "This booking was not made from an account, so it cannot be given as credit.",
} as const;

const refused = (error: string): Refusal => ({ ok: false, error });

const isCounter = (via: PaidVia | null | undefined): boolean => via === null || via === undefined || (COUNTER_METHODS as readonly string[]).includes(via);

/** How the booking's own payment was made. */
function howPaid(b: Booking): PaidHowKind {
  if (b.paymentStatus !== "paid") return "none";
  if (b.accountId) return "account";
  if (b.paidVia === "online") return "online";
  if (b.paidVia === "credit") return "credit";
  if (b.paidVia === "pass") return "pass";
  return isCounter(b.paidVia) ? "counter" : "online";
}

/**
 * The terms a booking would be cancelled on by staff, and each way of
 * settling it. Staff may cancel past the cutoff and while it is being played
 * (they may waive the venue's terms); the venue's late share is offered where
 * its terms would keep one, never invented where they would not.
 */
export async function staffCancelTerms(b: Booking, role: StaffRole): Promise<StaffCancelPreview> {
  const court = await getCourt(b.courtId);
  const venueId = court?.venueId ?? 0;
  const { zone } = await venueHours(venueId);
  // The terms the booking was sold on (ADR 0069, DEC-09): the late share offered here is the one the customer was shown. Staff
  // may still choose `back` (waive it), which is explicit and logged (`logCancelled`).
  const own = await bookingCancelTerms(b.id);
  const cutoff = own?.cutoffHours ?? 0;
  const late = !isWithinCancelWindow(b.date, b.startHour, cutoff, zone);
  const lateKeep = court ? (own?.lateKeep ?? null) : null;
  const keptPercent = late && lateKeep !== null ? lateKeep : null;
  const how = howPaid(b);
  const paid = how === "none" ? 0 : roundMoney((b.totalPrice - (b.sharesPaid ?? 0)) * (await paidPartLeft(b.id)));
  const deposit = roundMoney(Math.max(0, (b.depositPaid ?? 0) - (await depositGone(b.id))));
  // Paid at the counter before a share was handed back: goes back at the counter with the booking, whatever it owes now.
  const counterPart = roundMoney(b.counterPart ?? 0);
  const added = await extensionsToGiveBack(b.id);
  const extensions = added.amount;
  const bought = await addonPurchasesToGiveBack(b.id);
  const extras = roundMoney(bought.customer + bought.players);
  const all = roundMoney(paid + deposit + counterPart + extensions + extras);
  const account = await bookedFromAccount(b.id);
  const options: StaffCancelOption[] = [{ outcome: "back", refund: all, kept: 0 }];
  if (((how === "counter" && paid > 0) || counterPart > 0) && account) options.push({ outcome: "credit", refund: all, kept: 0 });
  if (keptPercent !== null && all > 0) {
    // A player's extras go back in full, as their share does; the rest by the booking's terms.
    const back = roundMoney((all - bought.players) * (1 - keptPercent / 100) + bought.players);
    options.push({ outcome: "keep", refund: back, kept: roundMoney(all - back) });
  }
  // The desk puts right its own counter takings of the day; anything older is a manager's (as `setPaymentStatus` says).
  const earlier = (how === "counter" && paid > 0 && paidBeforeToday(b.paidAt, zone)) || (counterPart > 0 && paidBeforeToday(b.counterPartAt ?? null, zone)) ||
    (extensions > 0 && paidBeforeToday(added.earliestPaidAt, zone)) ||
    (extras > 0 && paidBeforeToday(bought.earliestPaidAt, zone));
  return {
    code: b.code,
    name: b.name,
    date: b.date,
    startHour: b.startHour,
    endHour: b.endHour,
    seriesCode: b.seriesCode,
    paid,
    paidVia: b.paidVia ?? null,
    paidAt: b.paidAt,
    how,
    deposit,
    counterPart,
    extensions,
    extras,
    late,
    cutoffHours: cutoff,
    keptPercent,
    options,
    managerOnly: role === "desk" && earlier,
    kitOut: await hasOpenHire(b.id),
    account,
    terms: own?.source ?? "current",
    termsVersion: own?.version ?? null,
    access: await accessGivenTo(b.id),
  };
}

/** Made from a customer's account, which stored credit belongs to. */
async function bookedFromAccount(bookingId: number): Promise<boolean> {
  const row = (await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(bookingId)) as { user_id: number | null } | undefined;
  return row?.user_id !== null && row?.user_id !== undefined;
}

/** What cancelling this booking would do, for staff; a refusal where it cannot be cancelled. */
export async function previewStaffCancel(code: string, role: StaffRole): Promise<{ ok: true; preview: StaffCancelPreview } | Refusal> {
  const b = await findBookingByCode(code.trim());
  if (!b) return policyRefusal("BOOKING_NOT_FOUND");
  if (b.status === "cancelled") return policyRefusal("ALREADY_CANCELLED");
  return { ok: true, preview: await staffCancelTerms(b, role) };
}

/** What a customer is told before they confirm cancelling their own booking: what goes back and what the venue keeps. */
export interface CustomerCancelPreview {
  /** What goes back, the way it was paid (online, credit, a pass, or owed back at the counter). */
  refund: number;
  /** What the venue keeps of it, by the terms the booking was sold on. */
  kept: number;
  late: boolean;
  /** The share kept of a late cancellation; 100 where the court is given back with nothing refunded. */
  keptPercent: number | null;
  how: PaidHowKind;
  /**
   * The open game on it, which cancelling calls off (lib/games.ts `bookingCancelled`): `told`, how many of its players are
   * told (everybody in it or waiting for it, not those only invited). Null: no game, or one already called off.
   */
  game?: { id: number; told: number } | null;
}

/**
 * The figures a customer's own cancellation will use, worked out before they confirm (My Booking): what was paid as the
 * staff's preview counts it (`staffCancelTerms`), and the share the venue keeps by the terms the booking was sold on, as
 * the cancellation itself takes it (lib/store.ts `customerCancelCheck`). Writes nothing. Refused, in the cancellation's own
 * words, where the cancellation would refuse it (past the cutoff with no late cancelling, started, arrived, kit still out).
 */
export async function previewCustomerCancel(code: string, phone: string): Promise<{ ok: true; preview: CustomerCancelPreview } | Refusal> {
  const b = await findBooking(code, phone);
  if (!b) return policyRefusal("BOOKING_NOT_FOUND_CODE");
  return previewCancelOf(b);
}

/** The same, for one of a signed-in account's own bookings, found by the account (lib/store.ts `userBooking`). */
export async function previewAccountCancel(userId: number, bookingId: number): Promise<{ ok: true; preview: CustomerCancelPreview } | Refusal> {
  const b = await userBooking(userId, bookingId);
  if (!b) return policyRefusal("BOOKING_NOT_FOUND");
  return previewCancelOf(b);
}

async function previewCancelOf(b: Booking): Promise<{ ok: true; preview: CustomerCancelPreview } | Refusal> {
  // Refused exactly as the cancellation would refuse it (lib/store.ts `customerCancelCheck`): never a confirm for what cannot go through.
  const allowed = await customerCancelCheck(b);
  if (!allowed.ok) return allowed;
  const terms = await staffCancelTerms(b, "manager");
  const all = terms.options.find((o) => o.outcome === "back")!.refund;
  const game = await (await import("./games")).gameCalledOffBy(b.id);
  if (!allowed.late) return { ok: true, preview: { refund: all, kept: 0, late: false, keptPercent: null, how: terms.how, game } };
  const keep = allowed.keptPercent;
  // The staff preview's own `keep` where it is the same share (it leaves a player's extras whole); else the share of all of it.
  const option = keep !== null && terms.keptPercent === keep ? terms.options.find((o) => o.outcome === "keep") : undefined;
  const refund = keep === null ? all : (option?.refund ?? roundMoney(all * (1 - keep / 100)));
  return { ok: true, preview: { refund, kept: roundMoney(all - refund), late: true, keptPercent: keep, how: terms.how, game } };
}

/** Who is cancelling: recorded with any payout or credit. */
export interface CancellingStaff {
  id: number | null;
  name: string;
  role: StaffRole;
}

/** What was settled, once the cancellation has gone through: for the log and the screen. */
export interface Settled {
  outcome: CancelOutcome;
  refund: number;
  kept: number;
  /** Handed back at the counter, and how; or given as credit. */
  paidOut?: { amount: number; via: CounterMethod | null };
  credited?: number;
  /** Cancelled past the booking's own cutoff without keeping its late share: the venue's exception, logged as such (ADR 0069). */
  pastTerms?: true;
  /** What the customer had been given at the venue short of playing (ADR 0069, DEC-45), logged with the decision. */
  access?: AccessGiven;
}

/**
 * The settlement `adminCancelBooking` applies for the outcome staff chose,
 * worked out again from the booking as it is cancelled. With `expectRefund`,
 * refused if what would go back is no longer what staff were shown.
 */
function settlementFor(
  outcome: CancelOutcome,
  staff: CancellingStaff,
  expectRefund: number | undefined,
  out: { settled?: Settled }
): (b: Booking) => Promise<StaffCancelSettlement | Refusal> {
  return async (b) => {
    const terms = await staffCancelTerms(b, staff.role);
    const option = terms.options.find((o) => o.outcome === outcome);
    if (!option) return refused(outcome === "credit" && terms.how === "counter" && !terms.account ? COUNTER_REFUSALS.noAccount : COUNTER_REFUSALS.notOffered);
    if (expectRefund !== undefined && Math.abs(option.refund - expectRefund) > 0.004) return refused(COUNTER_REFUSALS.changed);
    if (terms.managerOnly && option.refund > 0) return refused(COUNTER_REFUSALS.manager);
    const share = outcome === "keep" ? (100 - terms.keptPercent!) / 100 : 1;
    out.settled = {
      outcome,
      refund: option.refund,
      kept: option.kept,
      // A decision past the booking's own terms, or about a customer who had been given access, is staff's exception: on the record.
      ...(terms.late && outcome !== "keep" ? { pastTerms: true } : {}),
      access: terms.access,
    };
    return {
      share,
      ...(outcome === "keep" ? { keptPercent: terms.keptPercent! } : {}),
      ...(outcome === "credit" ? { backAs: PAID_VIA_LABELS.credit } : {}),
      // Decided by the booking as it is cancelled, not as it was previewed: only counter money is paid out or credited here.
      settle: async (bookingId) => {
        const settled = await settleCounter(bookingId, outcome, share, outcome === "keep" ? terms.keptPercent : null, staff);
        if (settled) Object.assign(out.settled!, settled);
        // Time added after it was paid, taken at the counter: back the same way, each by its own method (lib/booking-extensions.ts).
        const added = await payOutExtensions(bookingId, outcome, share, outcome === "keep" ? terms.keptPercent : null, staff);
        if (added.paidOut > 0) out.settled!.paidOut = { amount: roundMoney((out.settled!.paidOut?.amount ?? 0) + added.paidOut), via: out.settled!.paidOut?.via ?? null };
        if (added.credited > 0) out.settled!.credited = roundMoney((out.settled!.credited ?? 0) + added.credited);
        // Extras added after booking, taken at the counter: back the same way, a player's in full (lib/addon-purchases.ts).
        const extras = await payOutAddonPurchases(bookingId, outcome, share, outcome === "keep" ? terms.keptPercent : null, staff);
        if (extras.paidOut > 0) out.settled!.paidOut = { amount: roundMoney((out.settled!.paidOut?.amount ?? 0) + extras.paidOut), via: out.settled!.paidOut?.via ?? null };
        if (extras.credited > 0) out.settled!.credited = roundMoney((out.settled!.credited ?? 0) + extras.credited);
      },
    };
  };
}

/**
 * The money paid at the counter on a booking (not on an account), `share` of it: its own payment, what is left of it, and
 * what the booker had paid there before a share was handed back (`counter_part`, lib/games.ts `unpayShare`), whether or not
 * the booking is paid now. One method where they were all taken the same way, else none said.
 */
async function counterMoney(bookingId: number, share = 1) {
  const row = (await getDb()
    .prepare(
      `SELECT b.code, b.user_id, b.payment_status, b.paid_via, b.account_id, (b.total_price - b.shares_paid)::float AS own,
              b.counter_part::float AS counter_part, b.counter_part_via, c.venue_id
         FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?`
    )
    .get(bookingId)) as
    | { code: string; user_id: number | null; payment_status: string; paid_via: string | null; account_id: number | null; own: number;
        counter_part: number; counter_part_via: string | null; venue_id: number }
    | undefined;
  if (!row) return null;
  const ownAtCounter = row.payment_status === "paid" && row.account_id === null && isCounter(row.paid_via as PaidVia | null);
  const own = ownAtCounter ? roundMoney(Number(row.own) * (await paidPartLeft(bookingId)) * share) : 0;
  const earlier = roundMoney(Number(row.counter_part ?? 0) * share);
  const amount = roundMoney(own + earlier);
  if (amount <= 0) return null;
  const methods = [...(own > 0 ? [row.paid_via] : []), ...(earlier > 0 ? [row.counter_part_via] : [])];
  const same = methods.every((m) => m === methods[0]);
  const via = same && (COUNTER_METHODS as readonly string[]).includes(methods[0] ?? "") ? (methods[0] as CounterMethod) : null;
  return { row, amount, via };
}

/**
 * The counter money of a booking just cancelled, read again with its row
 * claimed: handed back (a payout for the till) or given as credit. Nothing
 * where it was not paid at the counter after all.
 */
async function settleCounter(
  bookingId: number,
  outcome: CancelOutcome,
  share: number,
  keptPercent: number | null,
  staff: CancellingStaff
): Promise<Partial<Settled> | null> {
  const db = getDb();
  const counter = await counterMoney(bookingId, share);
  if (!counter) return null;
  const { row, amount } = counter;
  if (outcome === "credit") {
    if (row.user_id === null) throw new Error("credit without an account");
    await db
      .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id, admin_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(row.user_id, amount, ...withPhrase(said("srv.wallet.refund", { code: row.code })), bookingId, creditScope() === "venue" ? row.venue_id : null, staff.id);
    return { credited: amount };
  }
  const note = (await db.prepare("SELECT id FROM receipts WHERE source = ? AND kind = 'credit_note'").get(`booking:${bookingId}`)) as { id: number } | undefined;
  const { via } = counter;
  await db
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(row.venue_id, bookingId, note?.id ?? null, amount, via, keptPercent, staff.id, staff.name);
  return { paidOut: { amount, via } };
}

/**
 * Staff cancel a booking, settling what was paid as they chose (`back` where
 * not said, as every staff cancellation did). The same cancellation as
 * before: claimed once, so two at the same moment refund once.
 */
export async function staffCancel(
  code: string,
  staff: CancellingStaff,
  choice: { outcome?: CancelOutcome; expectRefund?: number } = {}
): Promise<{ result: CancelResult; settled: Settled | null }> {
  const out: { settled?: Settled } = {};
  const result = await adminCancelBooking(code, settlementFor(choice.outcome ?? "back", staff, choice.expectRefund, out));
  return { result, settled: result.ok ? (out.settled ?? null) : null };
}

/* ---------------- A weekly series, by staff ---------------- */

/** Each week of a series still to be played, and what cancelling it would do, for staff. */
export interface StaffSeriesWeek extends StaffCancelPreview {
  /** Cancellable now: not over, nothing on hire still out. */
  open: boolean;
}

async function seriesBookings(seriesCode: string): Promise<Booking[]> {
  const rows = (await getDb()
    .prepare("SELECT code FROM bookings WHERE UPPER(series_code) = UPPER(?) AND status = 'confirmed' ORDER BY date, start_min")
    .all(seriesCode.trim())) as { code: string }[];
  const out: Booking[] = [];
  for (const r of rows) {
    const b = await findBookingByCode(r.code);
    if (b) out.push(b);
  }
  return out;
}

/**
 * The upcoming weeks of a series, each with its own terms, as the customer's
 * series preview gives them (lib/store.ts `seriesCancelPlan`): inside the free
 * window all of it back; past it, the venue's late share where it keeps one.
 * Staff may cancel weeks a customer could not (past the cutoff), as they may
 * one booking. Weeks already played are left out.
 */
export async function previewStaffSeries(seriesCode: string, role: StaffRole): Promise<{ ok: true; weeks: StaffSeriesWeek[]; venueIds: number[] } | Refusal> {
  const all = await seriesBookings(seriesCode);
  if (all.length === 0) return refused("Series not found.");
  const weeks: StaffSeriesWeek[] = [];
  const venueIds = new Set<number>();
  for (const b of all) {
    const court = await getCourt(b.courtId);
    if (court) venueIds.add(court.venueId);
    const { zone } = await venueHours(court?.venueId ?? 0);
    if (isPastSlot(b.date, b.endHour, zone)) continue;
    const terms = await staffCancelTerms(b, role);
    weeks.push({ ...terms, open: !terms.kitOut });
  }
  return { ok: true, weeks, venueIds: [...venueIds] };
}

/** The venues a series' bookings are at, for the caller's access check. */
export async function seriesVenueIds(seriesCode: string): Promise<number[]> {
  const rows = (await getDb()
    .prepare(
      "SELECT DISTINCT c.venue_id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE UPPER(b.series_code) = UPPER(?)"
    )
    .all(seriesCode.trim())) as { venue_id: number }[];
  return rows.map((r) => r.venue_id);
}

/**
 * Cancel the weeks of a series staff chose, each on its own terms with the
 * outcome chosen: where a week has no such option (`keep` inside the free
 * window, `credit` on a week not paid at the counter), it goes back the way
 * it was paid. Each week is cancelled and settled in its own transaction,
 * once; a week that cannot go (kit out, a manager's refund, already
 * cancelled) is returned with why, and the others still go.
 */
export async function staffCancelSeries(
  seriesCode: string,
  codes: string[],
  staff: CancellingStaff,
  choice: { outcome?: CancelOutcome; expect?: Record<string, number> } = {}
): Promise<
  | { ok: true; cancelled: { booking: Booking; settled: Settled | null }[]; left: { code: string; error: string }[] }
  | Refusal
> {
  const plan = await previewStaffSeries(seriesCode, staff.role);
  if (!plan.ok) return plan;
  const byCode = new Map(plan.weeks.map((w) => [w.code.toUpperCase(), w]));
  const chosen = [...new Set(codes.map((c) => c.trim().toUpperCase()))];
  if (chosen.length === 0) return { ok: false, error: "Choose the weeks to cancel." };
  for (const c of chosen) if (!byCode.has(c)) return refused(COUNTER_REFUSALS.changed);
  const cancelled: { booking: Booking; settled: Settled | null }[] = [];
  const left: { code: string; error: string }[] = [];
  for (const c of chosen) {
    const week = byCode.get(c)!;
    const wanted = choice.outcome ?? "back";
    const outcome = week.options.some((o) => o.outcome === wanted) ? wanted : "back";
    const expect = choice.expect?.[week.code] ?? choice.expect?.[c];
    const done = await staffCancel(week.code, staff, { outcome, ...(expect !== undefined ? { expectRefund: expect } : {}) });
    if (done.result.ok) cancelled.push({ booking: done.result.booking, settled: done.settled });
    else left.push({ code: week.code, error: done.result.error });
  }
  return { ok: true, cancelled, left };
}

/* ---------------- What the till paid out ---------------- */

export interface CounterPayout {
  id: number;
  venueId: number;
  /**
   * What the money went back on: a booking's payout, or (ADR 0068) a tournament entry fee, a pass or a membership handed back from the owed list
   * (lib/entry-fee-refunds.ts). Ids are of their own table: `kind` and `id` together are the key.
   */
  kind: "booking" | "entry" | "pass" | "membership";
  /** A booking's code; empty for the others (see `what`). */
  bookingCode: string;
  /** For an entry fee, a pass or a membership: who and which. */
  what: string;
  amount: number;
  via: CounterMethod | null;
  keptPercent: number | null;
  /** The credit note it was paid out on. */
  creditNote: string | null;
  adminName: string;
  paidOutAt: string;
}

/**
 * Money handed back at the counter on a day (the venue's own day), for the till: newest first. A booking's payouts, and what staff handed back
 * from the owed list for a tournament entry fee, a counter-sold pass or membership (ADR 0068), so every counter payout is in one list.
 */
export async function counterPayoutsOn(venueIds: number[] | null, date: string): Promise<CounterPayout[]> {
  const bookings = await bookingPayoutsOn(venueIds, date);
  const fees: CounterPayout[] = (await feePayoutsOn(venueIds, date)).map((f) => ({
    id: f.id,
    venueId: f.venueId,
    kind: f.kind,
    bookingCode: "",
    what: f.what,
    amount: f.amount,
    via: f.via,
    keptPercent: null,
    creditNote: f.creditNote,
    adminName: f.adminName,
    paidOutAt: f.paidOutAt,
  }));
  return [...bookings, ...fees].sort((a, b) => b.paidOutAt.localeCompare(a.paidOutAt));
}

async function bookingPayoutsOn(venueIds: number[] | null, date: string): Promise<CounterPayout[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.venue_id, b.code, p.amount::float AS amount, p.via, p.kept_percent, r.number AS note_number, p.admin_name, p.paid_out_at
         FROM counter_payouts p JOIN bookings b ON b.id = p.booking_id LEFT JOIN receipts r ON r.id = p.credit_note_id
        WHERE p.paid_out_at >= ?::timestamptz AND p.paid_out_at < ?::timestamptz
          ${venueIds ? `AND p.venue_id IN (${venueIds.map(() => "?").join(",") || "NULL"})` : ""}
        ORDER BY p.id DESC`
    )
    // A day either side, then the venue's own day: its time zone decides.
    .all(`${addDays(date, -1)}T00:00:00Z`, `${addDays(date, 2)}T00:00:00Z`, ...(venueIds ?? []))) as {
    id: number;
    venue_id: number;
    code: string;
    amount: number;
    via: CounterMethod | null;
    kept_percent: number | null;
    note_number: string | null;
    admin_name: string;
    paid_out_at: string | Date;
  }[];
  const zones = new Map<number, string>();
  const out: CounterPayout[] = [];
  for (const r of rows) {
    if (!zones.has(r.venue_id)) zones.set(r.venue_id, (await venueHours(r.venue_id)).zone);
    const at = new Date(r.paid_out_at).toISOString();
    if (localDateOf(at, zones.get(r.venue_id)!) !== date) continue;
    out.push({
      id: r.id,
      venueId: r.venue_id,
      kind: "booking",
      bookingCode: r.code,
      what: "",
      amount: Number(r.amount),
      via: r.via,
      keptPercent: r.kept_percent,
      creditNote: r.note_number,
      adminName: r.admin_name,
      paidOutAt: at,
    });
  }
  return out;
}

/* ---------------- Owed back after the venue cancels ---------------- */

/**
 * The venue's own cancellations of many bookings at once: closing a day, a
 * court taken out of service, a rain-out, and the venue's API key
 * (docs/features/payments-and-credit.md#owed-back-after-the-venue-cancels).
 * Nobody stands at the till for each, and staff are not asked booking by
 * booking, so a counter payment on one is written down as owed back
 * (`counter_refunds_owed`) instead of being said to have gone back. It is the
 * same cancellation as a staff one (`adminCancelBooking`, `refundBooking`):
 * money paid online, with credit or with a pass goes back as it always did.
 *
 * Staff then settle each from the day list as a staff cancellation settles
 * (`settleCounter`): handed back at the counter (a payout with who and how, in
 * that day's cash-up) or as stored credit on the account it was booked from.
 * The booking's credit note is written then, by the member of staff settling
 * it, so the till, the credit note and the payout agree.
 *
 * A manager clearing a test booking from before going live, who says real
 * money was taken at the counter on it, owes it back the same way, with the
 * cause `test` (lib/test-bookings.ts).
 */
export const VENUE_CANCEL_CAUSES = ["closure", "outage", "rain", "api", "class", "test", "lesson_moved"] as const;
export type VenueCancelCause = (typeof VENUE_CANCEL_CAUSES)[number];
/**
 * What a customer's own cancellation of a booking paid at the counter writes (ADR 0074): the whole booking cancelled (a week of a series, a
 * class place, an account closed), or one person taken off it (lib/place-withdrawals.ts). A credit note is written as it always was; this is
 * the obligation to hand the money back, which the credit note is not.
 */
export const CUSTOMER_OWED_CAUSES = ["customer_cancelled", "place_withdrawn"] as const;
export type CustomerOwedCause = (typeof CUSTOMER_OWED_CAUSES)[number];
/**
 * What the list of counter money owed back holds: what the venue cancelled, a paid booking moved to a cheaper time (lib/move-money.ts), and
 * what the customer cancelled or took a person off (ADR 0074).
 */
export type OwedCause = VenueCancelCause | "moved_cheaper" | CustomerOwedCause;
export const isCustomerOwedCause = (c: OwedCause): c is CustomerOwedCause => (CUSTOMER_OWED_CAUSES as readonly string[]).includes(c);
export type OwedOutcome = Extract<CancelOutcome, "back" | "credit">;
export const isOwedOutcome = (v: unknown): v is OwedOutcome => v === "back" || v === "credit";

/** The venue cancels a booking as part of a closure, an outage, a rain-out or through its API: all of it back, a counter payment owed. */
export async function venueCancel(
  code: string,
  cause: VenueCancelCause,
  /**
   * `offer: false` where the venue is taking the time away (a closed day, a rain-out, a court out of service): the freed
   * place is offered to nobody. `within` is written in the cancellation's transaction (a closure taking the freed time).
   */
  opts: { offer?: boolean; within?: (booking: Booking) => Promise<void> } = {}
): Promise<CancelResult> {
  return adminCancelBooking(code, async () => ({ share: 1, owe: (bookingId) => oweCounter(bookingId, cause) }), opts);
}

/** The counter payment on a booking that cancelling it would give back (the rule `oweCounter` and settling use), or null where there is none. */
export async function counterPaymentOn(bookingId: number): Promise<number | null> {
  return (await counterMoney(bookingId))?.amount ?? null;
}

/**
 * In the cancellation's transaction: a counter payment on it written down as owed back. False where none was. Also
 * for a class's enrolments as the class is called off (lib/store.ts `cancelClassSession`).
 */
export async function oweCounter(bookingId: number, cause: VenueCancelCause): Promise<boolean> {
  // Time added after it was paid, taken at the counter: owed back too, a row each, whatever the booking's own payment was.
  await oweExtensions(bookingId, 1, cause);
  // So are extras added after booking and taken at the counter (lib/addon-purchases.ts).
  await oweAddonPurchases(bookingId, 1, cause);
  const counter = await counterMoney(bookingId);
  if (!counter) return false;
  await getDb()
    .prepare("INSERT INTO counter_refunds_owed (venue_id, booking_id, amount, via, cause) VALUES (?, ?, ?, ?, ?)")
    .run(counter.row.venue_id, bookingId, counter.amount, counter.via, cause);
  return true;
}

/**
 * In the customer's cancellation's transaction, with the booking's row claimed and the credit note written as ever: the counter payment on
 * it, less the venue's late share where the booking was cancelled late (`share`, from the terms it was sold on), written down as owed back.
 * The credit note is the tax document and is not money paid; this row is what tells staff to hand it back. One per booking cancelled (a
 * repeat writes nothing), and with `withdrawal` one per person taken off, for the part of the price that place gave back (`amount`).
 * False where nothing was paid at the counter (online, credit, a pass, an account, or not paid).
 */
export async function oweCounterToCustomer(bookingId: number, share: number, withdrawal?: { id: number; amount: number }): Promise<boolean> {
  // The whole booking cancelled: time added after it was paid is owed back too, less the same late share, a row each.
  if (!withdrawal) await oweExtensions(bookingId, share, "customer_cancelled");
  // Extras added after booking and taken at the counter: the customer's less the same late share, a player's in full (lib/addon-purchases.ts).
  if (!withdrawal) await oweAddonPurchases(bookingId, share, "customer_cancelled");
  const counter = await counterMoney(bookingId, withdrawal ? 1 : share);
  if (!counter) return false;
  const amount = withdrawal ? roundMoney(withdrawal.amount) : counter.amount;
  if (amount <= 0) return false;
  const done = await getDb()
    .prepare(
      `INSERT INTO counter_refunds_owed (venue_id, booking_id, amount, via, cause, withdrawal_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`
    )
    .run(counter.row.venue_id, bookingId, amount, counter.via, withdrawal ? "place_withdrawn" : "customer_cancelled", withdrawal?.id ?? null);
  return done.changes === 1;
}

/**
 * In the transaction of staff taking one person off a booking paid at the counter (ADR 0077): the staff hand the money over as they do it, so
 * it is written as the payout it is (who, how it was paid, on which credit note), as a staff cancellation's is (`settleCounter`), and the
 * cash-up takes it out of the till on the day and by the method it was handed over (ADR 0075). The credit note is written as ever and is
 * not touched. False where the booking was not paid at the counter (online, credit, a pass, an account): nothing was handed over.
 */
export async function handBackWithdrawnPlace(
  bookingId: number,
  w: { amount: number; creditNoteId: number; keptPercent: number | null },
  staff: { id: number; name: string }
): Promise<boolean> {
  const counter = await counterMoney(bookingId);
  if (!counter) return false;
  const amount = roundMoney(w.amount);
  if (amount <= 0) return false;
  await getDb()
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(counter.row.venue_id, bookingId, w.creditNoteId, amount, counter.via, w.keptPercent, staff.id, staff.name);
  return true;
}

/**
 * What these bookings still owe their customer at the counter, as a customer is told it (one line, the sum): "the venue will return RM x at
 * the counter", never that it has been returned (ADR 0074). Empty where nothing paid at the counter is still owed.
 */
export async function counterRefundLines(bookingIds: number[]): Promise<{ how: "counter"; amount: number }[]> {
  if (bookingIds.length === 0) return [];
  const row = (await getDb()
    .prepare(`SELECT COALESCE(SUM(amount), 0)::float AS total FROM counter_refunds_owed WHERE settled_at IS NULL AND booking_id IN (${bookingIds.map(() => "?").join(",")})`)
    .get(...bookingIds)) as { total: number };
  const amount = roundMoney(Number(row.total));
  return amount > 0 ? [{ how: "counter", amount }] : [];
}

/** The customer has been told (the cancellation message was written for them): what is still owed on these bookings records when. */
export async function counterOwedNotified(bookingIds: number[]): Promise<void> {
  if (bookingIds.length === 0) return;
  await getDb()
    .prepare(
      `UPDATE counter_refunds_owed SET customer_notified_at = now()
        WHERE customer_notified_at IS NULL AND settled_at IS NULL AND booking_id IN (${bookingIds.map(() => "?").join(",")})`
    )
    .run(...bookingIds);
}

/** A counter payment owed back on a booking the venue cancelled, for staff to settle. */
export interface OwedRefund {
  id: number;
  venueId: number;
  bookingId: number;
  bookingCode: string;
  name: string;
  /** When the booking was for. */
  date: string;
  startMin: number;
  amount: number;
  via: CounterMethod | null;
  cause: OwedCause;
  owedSince: string;
  /** When it was paid at the counter. */
  paidAt: string | null;
  /** Made from a customer's account: it may be given as stored credit there. */
  account: boolean;
  /** Paid at the counter on an earlier day: only a manager hands it back, as when staff cancel. */
  managerOnly: boolean;
  /** Settled already: how, by whom and when (`via`: the way it went back where that was not the way it was paid). */
  settled: { outcome: OwedOutcome; by: string; at: string; via: CounterMethod | null } | null;
  /** Owed, or handed back (a credit note is written either way and says nothing of which: ADR 0074). */
  status: "owed" | "completed";
  /** The customer cancelled, or took a person off; the venue's own causes and a move are not theirs. */
  byCustomer: boolean;
  /** When the customer was told the venue will return the money at the counter; null: not told. */
  notifiedAt: string | null;
  /** The booking has an email address, so a message can reach the customer. */
  hasEmail: boolean;
  /** The credit note already written for a customer's cancellation (the tax document, not proof of a refund); null for the rest. */
  creditNote: string | null;
  /** A manager's record of a cancellation from before migration 0346, written already settled (ADR 0078, lib/historical-counter-refunds.ts). */
  historical: boolean;
  /** For time added after the booking was paid, taken at the counter on a receipt of its own (lib/booking-extensions.ts): its minutes; else null. */
  extension: { id: number; minutes: number } | null;
  /** For extras added after booking, taken at the counter on a receipt of their own (lib/addon-purchases.ts): the purchase; else null. */
  extras: { purchaseId: number } | null;
}

export const OWED_REFUSALS = {
  notFound: "Nothing is owed back on that.",
  settled: "That was settled already. Look at the list again.",
  otherWay: "This one is handed back the way it was paid.",
} as const;

/** A counter payment taken on an earlier day than the venue's today: a manager's to give back (as `setPaymentStatus` says). */
function paidBeforeToday(paidAt: string | null, zone: string): boolean {
  return !paidAt || localDateOf(paidAt, zone) !== todayISO(zone);
}

interface OwedRow {
  id: number;
  venue_id: number;
  booking_id: number;
  amount: number;
  via: CounterMethod | null;
  cause: OwedCause;
  owed_since: string | Date;
  settled_at: string | Date | null;
  outcome: OwedOutcome | null;
  admin_name: string | null;
  code: string;
  withdrawal_id: number | null;
  settled_via: CounterMethod | null;
  customer_notified_at: string | Date | null;
  note_number: string | null;
  historical_finding: string | null;
  extension_id: number | null;
  extension_minutes: number | null;
  extension_paid_at: string | Date | null;
  addon_purchase_id: number | null;
  addon_paid_at: string | Date | null;
  addon_user_id: number | null;
}

// A customer's cancellation has its credit note already (the booking's, or the withdrawal's): it was written when they cancelled.
// So has time added after it was paid, whatever cancelled it: its receipt's credit note (lib/booking-extensions.ts).
const OWED_SQL = `SELECT o.id, o.venue_id, o.booking_id, o.amount::float AS amount, o.via, o.cause, o.owed_since, o.settled_at, o.outcome, o.admin_name, b.code,
                         o.withdrawal_id, o.settled_via, o.customer_notified_at, o.historical_finding,
                         o.extension_id, e.minutes AS extension_minutes, e.paid_at AS extension_paid_at,
                         o.addon_purchase_id, ap.paid_at AS addon_paid_at, ap.user_id AS addon_user_id,
                         CASE WHEN o.addon_purchase_id IS NOT NULL
                              THEN (SELECT n.number FROM receipts x JOIN receipts n ON n.kind = 'credit_note' AND n.credits_id = x.id
                                     WHERE x.kind = 'receipt' AND x.source = 'addon:' || o.addon_purchase_id ORDER BY n.id LIMIT 1)
                              WHEN o.extension_id IS NOT NULL
                              THEN (SELECT n.number FROM receipts x JOIN receipts n ON n.kind = 'credit_note' AND n.credits_id = x.id
                                     WHERE x.kind = 'receipt' AND x.source = 'booking-extension:' || o.extension_id ORDER BY n.id LIMIT 1)
                              ELSE (SELECT r.number FROM receipts r WHERE r.kind = 'credit_note'
                             AND r.source = CASE WHEN o.withdrawal_id IS NULL THEN 'booking:' || o.booking_id ELSE 'booking:' || o.booking_id || ':place:' || o.withdrawal_id END) END AS note_number
                    FROM counter_refunds_owed o JOIN bookings b ON b.id = o.booking_id LEFT JOIN booking_extensions e ON e.id = o.extension_id
                    LEFT JOIN addon_purchases ap ON ap.id = o.addon_purchase_id`;

async function toOwed(r: OwedRow, role: StaffRole, zones: Map<number, string>): Promise<OwedRefund | null> {
  const b = await findBookingByCode(r.code);
  if (!b) return null;
  if (!zones.has(r.venue_id)) zones.set(r.venue_id, (await venueHours(r.venue_id)).zone);
  return {
    id: r.id,
    venueId: r.venue_id,
    bookingId: r.booking_id,
    bookingCode: r.code,
    name: b.name,
    date: b.date,
    startMin: b.startMin,
    amount: Number(r.amount),
    via: r.via,
    cause: r.cause,
    owedSince: new Date(r.owed_since).toISOString(),
    paidAt: b.paidAt,
    // Extras added after booking are credited to whoever bought them.
    account: r.addon_purchase_id !== null ? r.addon_user_id !== null : await bookedFromAccount(r.booking_id),
    // Time added, and extras added, were taken when they were added, not when the booking was paid.
    managerOnly:
      role === "desk" &&
      paidBeforeToday(
        r.addon_purchase_id !== null && r.addon_paid_at
          ? new Date(r.addon_paid_at).toISOString()
          : r.extension_id !== null && r.extension_paid_at
            ? new Date(r.extension_paid_at).toISOString()
            : b.paidAt,
        zones.get(r.venue_id)!
      ),
    settled: r.settled_at && r.outcome ? { outcome: r.outcome, by: r.admin_name ?? "", at: new Date(r.settled_at).toISOString(), via: r.settled_via } : null,
    status: r.settled_at ? "completed" : "owed",
    byCustomer: isCustomerOwedCause(r.cause),
    notifiedAt: r.customer_notified_at ? new Date(r.customer_notified_at).toISOString() : null,
    hasEmail: !!b.email?.trim(),
    creditNote: isCustomerOwedCause(r.cause) || r.extension_id !== null || r.addon_purchase_id !== null ? r.note_number : null,
    historical: r.historical_finding !== null,
    extension: r.extension_id !== null ? { id: r.extension_id, minutes: Number(r.extension_minutes ?? 0) } : null,
    extras: r.addon_purchase_id !== null ? { purchaseId: Number(r.addon_purchase_id) } : null,
  };
}

/** What is still owed back at the counter at these venues (every venue where null: the platform's own), oldest first. */
export async function counterOwed(venueIds: number[] | null, role: StaffRole): Promise<OwedRefund[]> {
  if (venueIds && venueIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `${OWED_SQL} WHERE o.settled_at IS NULL${venueIds ? ` AND o.venue_id IN (${venueIds.map(() => "?").join(",")})` : ""} ORDER BY o.owed_since, o.id`
    )
    .all(...(venueIds ?? []))) as OwedRow[];
  const zones = new Map<number, string>();
  const out: OwedRefund[] = [];
  for (const r of rows) {
    const owed = await toOwed(r, role, zones);
    if (owed) out.push(owed);
  }
  return out;
}

/** One owed refund, settled or not, as `role` would be shown it. */
export async function owedRefund(id: number, role: StaffRole): Promise<OwedRefund | null> {
  const row = (await getDb().prepare(`${OWED_SQL} WHERE o.id = ?`).get(id)) as OwedRow | undefined;
  return row ? toOwed(row, role, new Map()) : null;
}

/**
 * Staff settle a counter payment owed back: `back`, handed back at the counter
 * the way it was paid (a payout for the till, by whom, on the credit note
 * written now), or `credit`, as stored credit on the account it was booked
 * from. Once: two members of staff at the same moment settle it once. The
 * front desk hands back only a payment taken today; anything older is a
 * manager's, as when staff cancel.
 */
export async function settleOwed(
  id: number,
  outcome: OwedOutcome,
  staff: CancellingStaff,
  /**
   * A customer's cancellation only (ADR 0074): the customer agreed to be handed it another way than they paid (cash, QR, transfer or card).
   * Recorded as the method used, beside the one it was paid by; `credit` is the other way, and is the outcome.
   */
  opts: { via?: CounterMethod } = {}
): Promise<{ ok: true; owed: OwedRefund; settled: Settled } | Refusal> {
  const owed = await owedRefund(id, staff.role);
  if (!owed) return refused(OWED_REFUSALS.notFound);
  if (owed.settled) return refused(OWED_REFUSALS.settled);
  if (owed.managerOnly) return refused(COUNTER_REFUSALS.manager);
  if (outcome === "credit" && !owed.account) return refused(COUNTER_REFUSALS.noAccount);
  if (opts.via !== undefined && (outcome !== "back" || !owed.byCustomer || !(COUNTER_METHODS as readonly string[]).includes(opts.via))) return refused(OWED_REFUSALS.otherWay);
  // The method actually used, where it is not the way it was paid.
  const usedVia = opts.via !== undefined && opts.via !== owed.via ? opts.via : null;
  const done = await withTransaction(async () => {
    const claimed = await getDb()
      .prepare("UPDATE counter_refunds_owed SET settled_at = now(), outcome = ?, admin_id = ?, admin_name = ?, settled_via = ? WHERE id = ? AND settled_at IS NULL")
      .run(outcome, staff.id, staff.name, usedVia, id);
    if (claimed.changes !== 1) return null;
    // A difference owed back after a paid booking was moved to a cheaper time: that sum alone, not the booking (lib/move-money.ts).
    if (owed.cause === "moved_cheaper") return settleMoveDifference(owed, outcome, staff);
    // Time added after it was paid: that sum alone, on the credit note written when the booking was cancelled (lib/booking-extensions.ts).
    if (owed.extension) return settleExtensionOwed(owed, outcome, staff, usedVia ?? owed.via);
    // Extras added after booking: that sum alone, on the credit note written when they were given back (lib/addon-purchases.ts).
    if (owed.extras) return settleAddonPurchaseOwed(owed, outcome, staff, usedVia ?? owed.via);
    // A customer's cancellation: its credit note was written when they cancelled; settling hands back exactly what was written down as owed.
    if (isCustomerOwedCause(owed.cause)) return settleCustomerOwed(owed, outcome, staff, usedVia ?? owed.via);
    // The credit note the cancellation left for now, written by whoever settles it: as stored credit, or the way it was paid.
    await creditBooking(owed.bookingId, "receipt.why.cancelled", 1, await paidPartLeft(owed.bookingId), outcome === "credit" ? PAID_VIA_LABELS.credit : undefined);
    return (await settleCounter(owed.bookingId, outcome, 1, null, staff)) ?? {};
  });
  if (!done) return refused(OWED_REFUSALS.settled);
  return {
    ok: true,
    owed: (await owedRefund(id, staff.role)) ?? owed,
    settled: { outcome, refund: owed.amount, kept: 0, ...done },
  };
}

/**
 * What a customer's cancellation (or a place they took off) wrote down as owed, settled in the claiming transaction: that sum alone (what is
 * left after the venue's late share, or the place's own part of the price), handed back as a payout for the till (who, when, how much, the
 * method used, and on which credit note, which was written when they cancelled), or, at the customer's request, as stored credit on the
 * account the booking was made from. The credit note itself is never rewritten: it is the tax document, and says the sale was reversed.
 */
async function settleCustomerOwed(
  owed: OwedRefund,
  outcome: OwedOutcome,
  staff: CancellingStaff,
  via: CounterMethod | null,
  /** A historical reconciliation's part handed back now (ADR 0078): that amount, and a payout the cash-up counts today only. */
  historical?: { amount: number }
): Promise<Partial<Settled>> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT b.code, b.user_id, b.late_cancelled, b.late_kept_percent, c.venue_id, o.withdrawal_id
         FROM counter_refunds_owed o JOIN bookings b ON b.id = o.booking_id JOIN courts c ON c.id = b.court_id WHERE o.id = ?`
    )
    .get(owed.id)) as { code: string; user_id: number | null; late_cancelled: number; late_kept_percent: number | null; venue_id: number; withdrawal_id: number | null };
  const note = (await db
    .prepare("SELECT id FROM receipts WHERE source = ? AND kind = 'credit_note'")
    .get(row.withdrawal_id === null ? `booking:${owed.bookingId}` : `booking:${owed.bookingId}:place:${row.withdrawal_id}`)) as { id: number } | undefined;
  if (outcome === "credit") {
    if (row.user_id === null) throw new Error("credit without an account");
    await db
      .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id, admin_id, withdrawal_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.user_id, owed.amount, ...withPhrase(said("srv.wallet.refund", { code: row.code })), owed.bookingId, creditScope() === "venue" ? row.venue_id : null, staff.id, row.withdrawal_id);
    return { credited: owed.amount };
  }
  let kept: number | null = null;
  if (row.withdrawal_id !== null) kept = ((await db.prepare("SELECT kept_percent FROM place_withdrawals WHERE id = ?").get(row.withdrawal_id)) as { kept_percent: number | null }).kept_percent;
  else if (row.late_cancelled === 1) kept = row.late_kept_percent;
  const amount = historical ? historical.amount : owed.amount;
  await db
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name, historical_reconciliation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(row.venue_id, owed.bookingId, note?.id ?? null, amount, via, kept, staff.id, staff.name, historical !== undefined);
  return { paidOut: { amount, via } };
}

/**
 * In a historical reconciliation's transaction (ADR 0078, lib/historical-counter-refunds.ts), with its owed row just written settled: the part
 * handed back now, as the payout a customer's cancellation is settled with (`settleCustomerOwed`), on the credit note written when they
 * cancelled, marked so the cash-up takes it out of today's till and leaves the note's own day as it was counted.
 */
export async function payOutHistorical(owedId: number, amount: number, via: CounterMethod, staff: CancellingStaff): Promise<{ amount: number; via: CounterMethod | null }> {
  const owed = await owedRefund(owedId, staff.role);
  if (!owed || !owed.historical || !isCustomerOwedCause(owed.cause)) throw new Error("historical owed row missing");
  const done = await settleCustomerOwed(owed, "back", staff, via, { amount });
  if (!done.paidOut) throw new Error("historical payout not written");
  return done.paidOut;
}

/**
 * A difference owed back at the counter after a paid booking was moved to a cheaper time, settled in the claiming transaction: its credit
 * note now (so the till, the credit note and the cash-up agree), then handed back the way it was paid (a payout with who and which note)
 * or, at the customer's request, as stored credit on the account it was booked from. Only this sum: never the booking's whole price.
 */
async function settleMoveDifference(owed: OwedRefund, outcome: OwedOutcome, staff: CancellingStaff): Promise<Partial<Settled>> {
  const db = getDb();
  const move = (await db.prepare("SELECT move_refund_id AS id FROM counter_refunds_owed WHERE id = ?").get(owed.id)) as { id: number | null } | undefined;
  if (!move?.id) throw new Error("move row missing");
  const note = await creditBookingMove(owed.bookingId, move.id, owed.amount, outcome === "credit" ? PAID_VIA_LABELS.credit : undefined);
  const row = (await db
    .prepare("SELECT b.code, b.user_id, c.venue_id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?")
    .get(owed.bookingId)) as { code: string; user_id: number | null; venue_id: number };
  if (outcome === "credit") {
    if (row.user_id === null) throw new Error("credit without an account");
    await db
      .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id, admin_id, move_refund_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.user_id, owed.amount, ...withPhrase(said("srv.wallet.refund", { code: row.code })), owed.bookingId, creditScope() === "venue" ? row.venue_id : null, staff.id, move.id);
    return { credited: owed.amount };
  }
  await db
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
    )
    .run(row.venue_id, owed.bookingId, note?.id ?? null, owed.amount, owed.via, staff.id, staff.name);
  return { paidOut: { amount: owed.amount, via: owed.via } };
}

/* ---------------- Saying what was done ---------------- */

/** In the activity log: the cancellation, how the money was settled, and any cash handed back at the counter. */
export async function logCancelled(admin: { id: number; name: string }, venueId: number, booking: Booking, settled: Settled | null): Promise<void> {
  // A booking a pass paid gives entries back, never money (ADR 0068): the log says what the pass's ledger took back.
  const how =
    booking.paymentStatus === "paid" && booking.paidVia === "pass"
      ? await passGivenBackWords(booking.id)
      : settled && settled.refund + settled.kept > 0
      ? settled.outcome === "credit"
        ? `; ${money(settled.credited ?? settled.refund)} given as stored credit`
        : settled.outcome === "keep"
          ? `; the venue kept ${money(settled.kept)} on its late terms, ${money(settled.refund)} back as paid`
          : `; ${money(settled.refund)} back as paid`
      : "";
  // The exceptions staff made, said plainly (ADR 0069, DEC-45): past the booking's own cutoff, or after the customer had arrived or been given the code.
  const exception = [
    settled?.pastTerms ? "past the cancellation cutoff the booking was sold on, the venue's late terms not applied" : "",
    settled?.access === "verified" || settled?.access === "self_checked_in" ? "the customer had checked in" : settled?.access === "code_viewed" ? "the door code had been shown to the customer" : "",
  ].filter(Boolean);
  await logAction(admin, {
    venueId,
    action: "booking.cancelled",
    bookingCode: booking.code,
    detail: `${booking.date} ${formatHour(booking.startHour)}, ${booking.name}, ${money(booking.totalPrice)}${
      booking.paymentStatus === "paid" ? " (was paid)" : ""
    }${how}${exception.length > 0 ? ` [${exception.join("; ")}]` : ""}`,
  });
  if (settled?.paidOut)
    await logAction(admin, {
      venueId,
      action: "payment.paid_out",
      bookingCode: booking.code,
      detail: `${money(settled.paidOut.amount)} handed back at the counter${settled.paidOut.via ? `, by ${PAID_VIA_LABELS[settled.paidOut.via]}` : ""}`,
    });
}

/** For the activity log: what a cancelled pass-paid booking took back into the pass (entries or minutes), and that no money moved. */
export async function passGivenBackWords(bookingId: number): Promise<string> {
  const row = (await getDb()
    .prepare(
      `SELECT COALESCE(SUM(e.delta), 0)::int AS back, MIN(p.kind) AS kind FROM pass_entries e JOIN passes p ON p.id = e.pass_id
        WHERE e.booking_id = ? AND e.delta > 0`
    )
    .get(bookingId)) as { back: number; kind: string | null };
  if (!row || row.back <= 0) return "; paid with a pass, and nothing went back to it (a late cancellation), no money paid out";
  const unit = row.kind === "time" ? (row.back === 1 ? "minute" : "minutes") : row.back === 1 ? "entry" : "entries";
  return `; ${row.back} ${unit} went back to the pass, no money paid out`;
}

/** What the customer is told of the money, where it was not all given back the way it was paid. */
export function settledWords(settled: Settled | null): { phrase: "p8a.msg.credit" | "p8a.msg.kept" | "p8a.msg.keptAll"; vars: Record<string, string> } | undefined {
  if (!settled || settled.refund + settled.kept <= 0) return undefined;
  if (settled.outcome === "credit" && settled.credited) return { phrase: "p8a.msg.credit", vars: { amount: money(settled.credited) } };
  if (settled.outcome === "keep")
    return settled.refund > 0
      ? { phrase: "p8a.msg.kept", vars: { kept: money(settled.kept), amount: money(settled.refund) } }
      : { phrase: "p8a.msg.keptAll", vars: {} };
  return undefined;
}

/* ---------------- What the customer is shown of it ---------------- */

/**
 * Where the money a customer paid at the counter for one booking stands, as My Booking and the account's bookings show it
 * for as long as the booking is listed (docs/features/payments-and-credit.md#what-the-customer-sees-of-a-counter-refund):
 *
 * - `owed`: written down as owed back (`counter_refunds_owed`) and not yet recorded as handed back. Never "refunded": a
 *   credit note or an owed row is the venue's record of an obligation, not of money paid (ADR 0074);
 * - `partly`: part of it handed back or given as credit, part still owed (a booking with several rows: its own payment,
 *   a place taken off, time added, extras, a move to a cheaper time; each row is settled whole);
 * - `refunded`: handed back at the counter, on the day a named member of staff recorded it (`counter_payouts`, or an
 *   owed row settled `back`), stored credit too where part went that way;
 * - `credited`: given as stored credit at the venue (`wallet_entries` written by staff, or an owed row settled `credit`);
 * - `nothing`: cancelled late on terms that kept all of it: nothing goes back, whatever way it was paid.
 *
 * Read only from the records the venue already keeps; nothing is written, paid or sent by reading it. Only the booking's
 * own money: extras a player of an open game bought for themself are theirs, not the booker's, and are left out. Who at
 * the venue handed it back is not said. No date is promised for a counter refund: the venue's refund period is for money
 * paid online (lib/payments.ts `refundStatusFor`), and nothing configures one for the counter.
 */
export type CounterRefundState = "owed" | "partly" | "refunded" | "credited" | "nothing" | "unverified" | "reviewed";

export interface CounterRefundStatus {
  bookingId: number;
  state: CounterRefundState;
  /** What was paid for it at the counter (its own payment, time added, extras bought with it); for `nothing`, what was paid however it was. */
  paid: number;
  /** Kept by the venue under the terms the booking was sold on (a late cancellation's share). */
  retained: number;
  /** Still owed back at the counter. */
  owed: number;
  /** Handed back at the counter, and the venue-calendar day the last of it was. */
  refunded: number;
  refundedOn: string | null;
  /** Given as stored credit, and the day the last of it was. */
  credited: number;
  creditedOn: string | null;
  /** How it was paid, and so how it goes back: a counter method, null where never recorded; for `nothing`, how it was paid. */
  via: PaidVia | null;
  /** The way it was handed back where the customer agreed to another than they paid by. */
  refundedVia: CounterMethod | null;
  historicalNotReturned?: number;
  /** The credit notes written for it (the record of the cancellation, not of the refund), each with its signed link. */
  creditNotes: { number: string; url: string }[];
}

/** For each of these bookings that has counter money owed, settled or kept, where it stands; nothing for the rest. */
export async function counterRefundStatus(bookingIds: number[]): Promise<CounterRefundStatus[]> {
  const ids = [...new Set(bookingIds)];
  if (ids.length === 0) return [];
  const db = getDb();
  const marks = ids.map(() => "?").join(",");
  const bookings = (await db
    .prepare(
      `SELECT b.id, b.status, b.payment_status, b.paid_via, b.account_id, b.total_price::float AS total, (b.total_price - b.shares_paid)::float AS own,
              b.counter_part::float AS counter_part, b.late_cancelled, b.late_kept_percent, c.venue_id
         FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id IN (${marks})`
    )
    .all(...ids)) as {
    id: number;
    status: string;
    payment_status: string;
    paid_via: PaidVia | null;
    account_id: number | null;
    total: number;
    own: number;
    counter_part: number;
    late_cancelled: number;
    late_kept_percent: number | null;
    venue_id: number;
  }[];
  // A player's own extras are theirs (lib/addon-purchases.ts): neither owed to nor handed back to the booker.
  const notPlayers = (col: string) => `(${col} IS NULL OR NOT EXISTS (SELECT 1 FROM addon_purchases ap WHERE ap.id = ${col} AND ap.bought_by = 'player'))`;
  const owedRows = (await db
    .prepare(
      `SELECT o.booking_id, o.amount::float AS amount, o.via, o.settled_at, o.outcome, o.settled_via,
              o.historical_earlier_on::text AS earlier_on, COALESCE(o.historical_now_amount, 0)::float AS now_amount,
              COALESCE(o.historical_remainder, 0)::float AS historical_remainder
         FROM counter_refunds_owed o WHERE o.booking_id IN (${marks}) AND ${notPlayers("o.addon_purchase_id")}`
    )
    .all(...ids)) as {
    booking_id: number;
    amount: number;
    via: CounterMethod | null;
    settled_at: string | Date | null;
    outcome: OwedOutcome | null;
    settled_via: CounterMethod | null;
    earlier_on: string | null;
    now_amount: number;
    historical_remainder: number;
  }[];
  const payouts = (await db
    .prepare(`SELECT p.booking_id, p.amount::float AS amount, p.paid_out_at FROM counter_payouts p WHERE p.booking_id IN (${marks}) AND ${notPlayers("p.addon_purchase_id")}`)
    .all(...ids)) as { booking_id: number; amount: number; paid_out_at: string | Date }[];
  // Stored credit a member of staff gave for it: a counter payment given back as credit (the only credit staff write against a booking).
  const credits = (await db
    .prepare(`SELECT w.booking_id, w.amount::float AS amount, w.created_at FROM wallet_entries w WHERE w.booking_id IN (${marks}) AND w.amount > 0 AND w.admin_id IS NOT NULL`)
    .all(...ids)) as { booking_id: number; amount: number; created_at: string | Date }[];
  // Money taken at the counter after it was booked: time added, and extras bought with it (not a player's own).
  const extensions = (await db
    .prepare(`SELECT booking_id, COALESCE(SUM(amount), 0)::float AS amount FROM booking_extensions WHERE booking_id IN (${marks}) AND paid_via IS NOT NULL GROUP BY booking_id`)
    .all(...ids)) as { booking_id: number; amount: number }[];
  const extras = (await db
    .prepare(
      `SELECT booking_id, COALESCE(SUM(amount), 0)::float AS amount FROM addon_purchases
        WHERE booking_id IN (${marks}) AND status IN ('paid', 'given_back') AND paid_via IN ('cash', 'qr', 'transfer', 'card') AND bought_by <> 'player'
        GROUP BY booking_id`
    )
    .all(...ids)) as { booking_id: number; amount: number }[];
  const notes = (await db
    .prepare(
      `SELECT r.id, r.number, r.source FROM receipts r
        WHERE r.kind = 'credit_note' AND (${ids.map(() => "(r.source = ? OR r.source LIKE ?)").join(" OR ")}) ORDER BY r.id`
    )
    .all(...ids.flatMap((id) => [`booking:${id}`, `booking:${id}:%`]))) as { id: number; number: string; source: string }[];

  const unreviewed = new Set(await (await import("./historical-counter-refunds")).unreviewedCancellationIds(
    bookings.filter(b => b.status === "cancelled" && b.payment_status === "paid" && b.account_id === null && isCounter(b.paid_via)).map(b => Number(b.id))
  ));
  const zones = new Map<number, string>();
  const day = async (venueId: number, at: string | Date | null) => {
    if (at === null) return null;
    // Already a day on the venue's calendar (a cancellation from before the obligation was written, handed back at the time).
    if (isDay(at)) return at;
    if (!zones.has(venueId)) zones.set(venueId, (await venueHours(venueId)).zone);
    return localDateOf(new Date(at).toISOString(), zones.get(venueId)!);
  };
  const latest = <R>(rows: R[], at: (r: R) => string | Date | null): string | Date | null =>
    rows.reduce<string | Date | null>((last, r) => {
      const when = at(r);
      return when !== null && (last === null || new Date(when) > new Date(last)) ? when : last;
    }, null);
  const isDay = (x: string | Date | null): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const handedBackAt = (o: (typeof owedRows)[number]) => (o.earlier_on !== null && !(Number(o.now_amount) > 0) ? o.earlier_on : o.settled_at);
  const sum = (rows: { amount: number }[]) => roundMoney(rows.reduce((s, r) => s + Number(r.amount), 0));

  const out: CounterRefundStatus[] = [];
  for (const id of ids) {
    const b = bookings.find((x) => Number(x.id) === id);
    if (!b) continue;
    const mine = <R extends { booking_id: number }>(rows: R[]) => rows.filter((r) => Number(r.booking_id) === id);
    const owed = mine(owedRows);
    const open = owed.filter((o) => o.settled_at === null);
    const back = owed.filter((o) => o.settled_at !== null && o.outcome === "back");
    const toCredit = owed.filter((o) => o.settled_at !== null && o.outcome === "credit");
    const paidOut = mine(payouts);
    const credited = mine(credits);
    const paid = b.payment_status === "paid";
    // Its own payment taken at the counter (not on an account, credit, a pass or online).
    const counterPaid = paid && b.account_id === null && isCounter(b.paid_via);
    // Paid there before a share was handed back (lib/games.ts `unpayShare`), whether or not it is paid now.
    const counterPart = roundMoney(Number(b.counter_part ?? 0));
    if (!counterPaid && counterPart <= 0 && owed.length === 0 && paidOut.length === 0) {
      // Paid another way and cancelled late on terms that kept all of it: nothing goes back, and the page says so.
      if (paid && b.status === "cancelled" && b.late_cancelled === 1 && (b.late_kept_percent ?? 0) >= 100 && b.total > 0)
        out.push({ ...empty(id), state: "nothing", paid: roundMoney(b.total), retained: roundMoney(b.total), via: b.paid_via });
      continue;
    }
    // A settled row has its payout (or credit) written beside it in the same transaction: the larger of the two counts it once,
    // and a staff cancellation's own payout or credit, which has no owed row, is counted too.
    const refunded = Math.max(sum(back), sum(paidOut));
    const creditedSum = Math.max(sum(toCredit), counterPaid || counterPart > 0 ? sum(credited) : 0);
    const stillOwed = sum(open);
    const ownOnly = counterPaid ? roundMoney(Number(b.own)) : 0;
    const ownCounter = roundMoney(ownOnly + counterPart);
    const paidAtCounter = roundMoney(ownCounter + sum(mine(extensions)) + sum(mine(extras)));
    const keptPercent = b.status === "cancelled" && b.late_cancelled === 1 ? (b.late_kept_percent ?? 0) : 0;
    const retained =
      keptPercent > 0 && ownCounter > 0 ? roundMoney((ownOnly * (await paidPartLeft(id)) + counterPart) * (keptPercent / 100)) : 0;
    const historicalNotReturned = roundMoney(owed.reduce((total, row) => total + Number(row.historical_remainder), 0));
    let state: CounterRefundState;
    if (unreviewed.has(id)) state = "unverified";
    else if (stillOwed > 0) state = refunded + creditedSum > 0 ? "partly" : "owed";
    else if (historicalNotReturned > 0) state = "reviewed";
    else if (refunded > 0) state = "refunded";
    else if (creditedSum > 0) state = "credited";
    else if (b.status === "cancelled" && retained > 0 && retained >= ownCounter - 0.005) state = "nothing";
    // Paid at the counter with nothing owed, handed back or kept on record (still to come, or cancelled before the obligation was
    // written, ADR 0078): nothing is said, rather than a guess.
    else continue;
    const otherWay = back.map((o) => o.settled_via).find((v): v is CounterMethod => v !== null) ?? null;
    out.push({
      bookingId: id,
      state,
      paid: state === "nothing" ? ownCounter : paidAtCounter,
      retained,
      owed: stillOwed,
      refunded,
      // A cancellation from before the obligation was written, found handed back at the time and nothing now (ADR 0078): the day it
      // actually was, never the day a manager recorded it. Its payout, where part is handed back now, is dated now.
      refundedOn: refunded > 0 ? await day(b.venue_id, latest([...back.map(handedBackAt), ...paidOut.map((p) => p.paid_out_at)], (x) => (isDay(x) ? `${x}T12:00:00Z` : x))) : null,
      credited: creditedSum,
      creditedOn: creditedSum > 0 ? await day(b.venue_id, latest([...toCredit.map((o) => o.settled_at), ...credited.map((w) => w.created_at)], (x) => x)) : null,
      via: counterPaid ? b.paid_via : (owed[0]?.via ?? null),
      refundedVia: otherWay,
      ...(historicalNotReturned > 0 ? { historicalNotReturned } : {}),
      creditNotes: notes
        .filter((n) => n.source === `booking:${id}` || n.source.startsWith(`booking:${id}:`))
        .map((n) => ({ number: n.number, url: receiptPath(documentRef(Number(n.id))) })),
    });
  }
  return out;
}

function empty(bookingId: number): CounterRefundStatus {
  return { bookingId, state: "nothing", paid: 0, retained: 0, owed: 0, refunded: 0, refundedOn: null, credited: 0, creditedOn: null, via: null, refundedVia: null, creditNotes: [] };
}
