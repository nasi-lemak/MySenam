import { offered, priceChoice, type BookingAddon, type Chosen } from "./addons";
import { getDb, withTransaction } from "./db";
import { creditReceipt, documentFor, issueReceipt, paidVia } from "./documents";
import { gatewayFor } from "./gateways";
import { errorText, translator, type ErrorCode } from "./i18n";
import { formatMinute } from "./interval";
import { creditScope } from "./mode";
import { receiptPath } from "./receipts";
import { roundMoney } from "./region";
import { said, withPhrase } from "./staff-text";
import { isPastSlot } from "./time";
import { COUNTER_METHODS, PAID_VIA_LABELS, type CounterMethod, type Refusal, type Sport } from "./types";
import { venueZoneOf } from "./zones";

/**
 * Extras added after booking (docs/features/payments-and-credit.md#extras-added-after-booking; the team's decisions of
 * 23 November 2026, delegated by the owner).
 *
 * - **Who.** The booking's customer, from My Booking, until the booking starts; a player in an open game on it, for
 *   themselves, until it starts (the host's booking is not changed); the desk, at the counter, on any booking still
 *   to end. Offered and checked as at booking (lib/addons.ts `priceChoice`): what the venue offers for the booking's
 *   sport, and rentals within the stock left for its hours, counted with every booking's extras and every purchase not
 *   cancelled, under the extras' row locks so two at once cannot both take the last racket.
 * - **Paid as a new purchase is.** Online where the venue takes payment online (lib/payments.ts `startAddonPayment`,
 *   settled by `claimAddonPurchase`), else at the counter, where the desk takes it by the method staff choose
 *   (`collectAddonPurchase`, none preselected). The desk adding extras takes them by the method chosen at once. The
 *   booking's own price and receipt stay as they were sold; each purchase is sold on a receipt of its own
 *   (`addon:<id>`), the customer's or the player's, with the venue's tax inside the price as with everything else.
 *   Owed and not paid, it can be taken off by whoever added it (or the desk) and gives its rentals back.
 * - **Cancelled with the booking, by the booking's rules.** The customer's own extras are credited by the same share
 *   as the booking (all of it, or what is left after the venue's late share), and given back the way they were paid:
 *   online, owed back on their payment; at the counter, owed back on the counter list or handed back by the desk, a
 *   row or payout of their own (ADR 0074, ADR 0075). A player's are given back in full, as their share is, when the
 *   booking goes or they leave the game before it starts. Unpaid ones are simply no longer owed.
 */

export const addonSource = (id: number): string => `addon:${id}`;

export type BoughtBy = "customer" | "player" | "desk";
export type PurchaseStatus = "owed" | "paid" | "given_back" | "cancelled";

/** One purchase as its buyer, or the desk, sees it. */
export interface AddonPurchaseView {
  id: number;
  bookingId: number;
  bookingCode: string;
  boughtBy: BoughtBy;
  /** For an open-game player's own: their place, and their name (shown to staff only). */
  gamePlayerId: number | null;
  name: string;
  lines: BookingAddon[];
  amount: number;
  status: PurchaseStatus;
  /** How it was paid, once paid: a counter method or "online"; null for a free one. */
  via: string | null;
  /** The receipt's reference ("R12"), once written. */
  receipt: string | null;
  /** Where the buyer reads it (lib/receipts.ts `receiptPath`). */
  receiptUrl: string | null;
  /** A payment page opened for it in the last half hour and not yet paid. */
  paying: boolean;
}

const ENGLISH = translator("en");
function refuse(code: ErrorCode, vars?: Record<string, string | number>, status = 409): Refusal & { status: number } {
  return { ok: false, error: errorText(ENGLISH, code, vars), code, ...(vars ? { vars } : {}), status };
}

interface PurchaseRow {
  id: number;
  booking_id: number;
  venue_id: number;
  bought_by: BoughtBy;
  game_player_id: number | null;
  user_id: number | null;
  name: string;
  phone: string | null;
  amount: number;
  status: PurchaseStatus;
  paid_via: string | null;
  paid_at: unknown;
  payment_id: number | null;
}

const SELECT = `SELECT p.id, p.booking_id, p.venue_id, p.bought_by, p.game_player_id, p.user_id, p.name, p.phone, p.amount::float AS amount,
                       p.status, p.paid_via, p.paid_at, p.payment_id FROM addon_purchases p`;

async function linesOf(ids: number[]): Promise<Map<number, BookingAddon[]>> {
  const out = new Map<number, BookingAddon[]>();
  if (ids.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT purchase_id, addon_id, name, kind, quantity, unit_price::float AS unit_price FROM addon_purchase_lines
        WHERE purchase_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`
    )
    .all(...ids)) as { purchase_id: number; addon_id: number; name: string; kind: BookingAddon["kind"]; quantity: number; unit_price: number }[];
  for (const r of rows)
    out.set(r.purchase_id, [
      ...(out.get(r.purchase_id) ?? []),
      { addonId: r.addon_id, name: r.name, kind: r.kind, quantity: Number(r.quantity), unitPrice: Number(r.unit_price) },
    ]);
  return out;
}

async function toViews(rows: PurchaseRow[]): Promise<AddonPurchaseView[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const lines = await linesOf(rows.map((r) => r.id));
  const codes = new Map(
    (
      (await db.prepare(`SELECT id, code FROM bookings WHERE id IN (${rows.map(() => "?").join(",")})`).all(...rows.map((r) => r.booking_id))) as {
        id: number;
        code: string;
      }[]
    ).map((r) => [Number(r.id), r.code])
  );
  const out: AddonPurchaseView[] = [];
  for (const r of rows) {
    const doc = r.status === "paid" ? await documentFor(addonSource(r.id)) : null;
    const paying =
      r.status === "owed" &&
      !!(await db
        .prepare("SELECT 1 FROM online_payments WHERE addon_purchase_id = ? AND purpose = 'addon' AND status = 'pending' AND created_at > datetime('now', '-30 minutes')")
        .get(r.id));
    out.push({
      id: r.id,
      bookingId: r.booking_id,
      bookingCode: codes.get(r.booking_id) ?? "",
      boughtBy: r.bought_by,
      gamePlayerId: r.game_player_id,
      name: r.name,
      lines: lines.get(r.id) ?? [],
      amount: Number(r.amount),
      status: r.status,
      via: r.paid_via,
      receipt: doc?.ref ?? null,
      receiptUrl: doc ? receiptPath(doc.ref) : null,
      paying,
    });
  }
  return out;
}

/** The extras added to a booking after it was made, oldest first: its customer's own (`customer`), one player's, or all of them. */
export async function purchasesOn(bookingId: number, whose: "all" | "customer" | { gamePlayerId: number } = "all"): Promise<AddonPurchaseView[]> {
  const where =
    whose === "all" ? "" : whose === "customer" ? " AND p.game_player_id IS NULL" : " AND p.game_player_id = ?";
  const rows = (await getDb()
    .prepare(`${SELECT} WHERE p.booking_id = ?${where} AND p.status IN ('owed', 'paid') ORDER BY p.id`)
    .all(bookingId, ...(typeof whose === "object" ? [whose.gamePlayerId] : []))) as PurchaseRow[];
  return toViews(rows);
}

/** Each booking's extras added afterwards and not cancelled: for the day list, ready to hand over and to take. */
export async function purchasesFor(bookingIds: number[]): Promise<Map<number, AddonPurchaseView[]>> {
  const out = new Map<number, AddonPurchaseView[]>();
  if (bookingIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(`${SELECT} WHERE p.booking_id IN (${bookingIds.map(() => "?").join(",")}) AND p.status IN ('owed', 'paid') ORDER BY p.id`)
    .all(...bookingIds)) as PurchaseRow[];
  for (const v of await toViews(rows)) out.set(v.bookingId, [...(out.get(v.bookingId) ?? []), v]);
  return out;
}

export async function purchaseById(id: number): Promise<AddonPurchaseView | null> {
  const row = (await getDb().prepare(`${SELECT} WHERE p.id = ?`).get(id)) as PurchaseRow | undefined;
  return row ? ((await toViews([row]))[0] ?? null) : null;
}

/** Who is adding them. */
export type Buyer =
  | { kind: "customer" }
  | { kind: "player"; userId: number }
  | { kind: "desk"; via: CounterMethod | null; staff: { id: number | null; name: string } };

export type AddResult = { ok: true; purchase: AddonPurchaseView } | (Refusal & { status: number });

interface LockedBooking {
  id: number;
  code: string;
  status: string;
  date: string;
  start_min: number;
  end_min: number;
  sport: Sport;
  user_id: number | null;
  name: string;
  phone: string;
  venue_id: number;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
}

/**
 * Add extras to a booking already made: checked against what the venue offers and the stock left for the booking's
 * hours, under the booking's row lock and the extras' own, and recorded as a purchase of its own. The customer's and a
 * player's are owed until paid; the desk's are taken at once by the method staff chose (`via`, never assumed: refused
 * without one where there is something to take). Free extras need no payment.
 */
export async function addExtras(bookingId: number, chosen: Chosen[], buyer: Buyer): Promise<AddResult> {
  if (chosen.length === 0) return refuse("XA_NOTHING_CHOSEN", undefined, 400);
  if (buyer.kind === "desk" && buyer.via !== null && !(COUNTER_METHODS as readonly string[]).includes(buyer.via))
    return refuse("XA_METHOD", { methods: COUNTER_METHODS.join(", ") }, 400);
  const db = getDb();
  const done = await withTransaction(async (): Promise<{ id: number } | (Refusal & { status: number })> => {
    const b = (await db
      .prepare(
        `SELECT b.id, b.code, b.status, b.date, b.start_min, b.end_min, b.sport, b.user_id, b.name, b.phone, c.venue_id, v.time_zone, v.lat, v.lng
           FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id WHERE b.id = ? FOR UPDATE OF b`
      )
      .get(bookingId)) as LockedBooking | undefined;
    if (!b) return refuse("BOOKING_NOT_FOUND", undefined, 404);
    if (b.status !== "confirmed") return refuse("XA_BOOKING_GONE");
    const zone = venueZoneOf(b);
    // The customer and players until it starts; the desk until it ends.
    if (buyer.kind === "desk" ? isPastSlot(b.date, b.end_min / 60, zone) : isPastSlot(b.date, b.start_min / 60, zone)) return refuse(buyer.kind === "desk" ? "XA_BOOKING_OVER" : "XA_STARTED");
    let who = { userId: b.user_id, name: b.name, phone: b.phone as string | null, gamePlayerId: null as number | null };
    if (buyer.kind === "player") {
      const p = (await db
        .prepare(
          `SELECT p.id, u.name, u.phone FROM open_game_players p JOIN open_games g ON g.id = p.game_id JOIN users u ON u.id = p.user_id
            WHERE g.booking_id = ? AND p.user_id = ? AND p.status = 'accepted' AND g.status <> 'cancelled'`
        )
        .get(b.id, buyer.userId)) as { id: number; name: string; phone: string | null } | undefined;
      if (!p) return refuse("XA_NOT_IN_GAME", undefined, 404);
      who = { userId: buyer.userId, name: p.name, phone: p.phone, gamePlayerId: Number(p.id) };
    }
    // The extras' rows, in one order, so two adding the last one at once are counted one after the other.
    const ids = [...new Set(chosen.map((c) => c.addonId))].filter((id) => Number.isInteger(id)).sort((x, y) => x - y);
    if (ids.length > 0) await db.prepare(`SELECT id FROM venue_addons WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY id FOR UPDATE`).all(...ids);
    const priced = await priceChoice(chosen, { venueId: b.venue_id, sport: b.sport, date: b.date, span: { start: b.start_min, end: b.end_min } });
    if (!priced.ok) return { ...priced, status: 409 };
    const free = priced.total <= 0;
    if (buyer.kind === "desk" && !free && buyer.via === null) return refuse("XA_METHOD", { methods: COUNTER_METHODS.join(", ") }, 400);
    const paidNow = free || buyer.kind === "desk";
    const row = (await db
      .prepare(
        `INSERT INTO addon_purchases (booking_id, venue_id, bought_by, game_player_id, user_id, name, phone, amount, status, paid_via, paid_at, admin_id, admin_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${paidNow ? "now()" : "NULL"}, ?, ?) RETURNING id`
      )
      .get(
        b.id,
        b.venue_id,
        buyer.kind,
        who.gamePlayerId,
        who.userId,
        who.name,
        who.phone,
        priced.total,
        paidNow ? "paid" : "owed",
        paidNow && !free && buyer.kind === "desk" ? buyer.via : null,
        buyer.kind === "desk" ? buyer.staff.id : null,
        buyer.kind === "desk" ? buyer.staff.name : null
      )) as { id: number };
    for (const l of priced.lines)
      await db
        .prepare("INSERT INTO addon_purchase_lines (purchase_id, addon_id, name, kind, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?)")
        .run(row.id, l.addonId, l.name, l.kind, l.quantity, l.unitPrice);
    return { id: Number(row.id) };
  });
  if ("ok" in done) return done;
  await receiptAddonPurchase(done.id);
  return { ok: true, purchase: (await purchaseById(done.id))! };
}

/**
 * The receipt of a purchase paid for, once: each extra a line, the method it was taken by, the buyer's own (the
 * customer's, or the player's), filed under the booking's heading in the sales journal (lib/accounting.ts `categoryOf`).
 * Null for a free one or one not paid.
 */
export async function receiptAddonPurchase(id: number): Promise<{ number: string; ref: string } | null> {
  const p = (await getDb()
    .prepare(
      `SELECT p.id, p.amount::float AS amount, p.status, p.paid_via, p.user_id, p.name, p.phone, p.venue_id, b.code, b.date, b.start_min, b.end_min, c.name AS court
         FROM addon_purchases p JOIN bookings b ON b.id = p.booking_id JOIN courts c ON c.id = b.court_id WHERE p.id = ?`
    )
    .get(id)) as
    | { id: number; amount: number; status: PurchaseStatus; paid_via: string | null; user_id: number | null; name: string; phone: string | null; venue_id: number; code: string; date: string; start_min: number; end_min: number; court: string }
    | undefined;
  if (!p || p.status !== "paid" || Number(p.amount) <= 0 || !p.paid_via) return null;
  const already = await documentFor(addonSource(id));
  if (already) return { number: already.number, ref: already.ref };
  const lines = (await linesOf([id])).get(id) ?? [];
  const when = `${p.court}, ${p.date} ${formatMinute(p.start_min)}–${formatMinute(p.end_min)}`;
  const doc = await issueReceipt({
    source: addonSource(id),
    venueId: p.venue_id,
    userId: p.user_id,
    name: p.name,
    phone: p.phone,
    lines: lines.map((l) => ({
      description: `${l.quantity} × ${l.name}${l.kind === "rental" ? " (hire)" : ""}, ${when}: added to ${p.code}`,
      amount: roundMoney(l.quantity * l.unitPrice),
    })),
    paidVia: p.paid_via === "online" ? paidVia("online", await gatewayNameOf(id)) : PAID_VIA_LABELS[p.paid_via as CounterMethod],
    taxable: true,
    note: `Booking ${p.code}`,
  });
  return doc ? { number: doc.number, ref: doc.ref } : null;
}

/** The gateway a purchase was paid online through, by name ("Billplz"), for its receipt. */
async function gatewayNameOf(id: number): Promise<string | undefined> {
  const row = (await getDb().prepare("SELECT o.provider FROM addon_purchases p JOIN online_payments o ON o.id = p.payment_id WHERE p.id = ?").get(id)) as { provider: string } | undefined;
  return row ? (gatewayFor(row.provider)?.name ?? undefined) : undefined;
}

/** The booking a purchase is on, locked: every settling of a purchase takes the booking first, as cancelling does. */
export async function lockBookingOfPurchase(id: number): Promise<void> {
  await getDb().prepare("SELECT id FROM bookings WHERE id = (SELECT booking_id FROM addon_purchases WHERE id = ?) FOR UPDATE").get(id);
}

/**
 * Money that came in on a page for a purchase, in the paying transaction after `lockBookingOfPurchase`: it pays the
 * purchase, if it is still owed for that amount and its booking stands. Not if it was taken at the counter or on
 * another page meanwhile, taken off, or the booking went: false, and the caller owes the payment back, unreceipted.
 */
export async function claimAddonPurchase(id: number, payment: { id: number; amount: number }): Promise<boolean> {
  const db = getDb();
  const p = (await db
    .prepare("SELECT p.amount::float AS amount, b.status FROM addon_purchases p JOIN bookings b ON b.id = p.booking_id WHERE p.id = ? AND p.status = 'owed'")
    .get(id)) as { amount: number; status: string } | undefined;
  if (!p || p.status !== "confirmed" || Math.abs(Number(p.amount) - Number(payment.amount)) > 0.005) return false;
  const marked = await db
    .prepare("UPDATE addon_purchases SET status = 'paid', paid_via = 'online', paid_at = now(), payment_id = ? WHERE id = ? AND status = 'owed'")
    .run(payment.id, id);
  return marked.changes === 1;
}

export type CollectResult = { ok: true; purchase: AddonPurchaseView } | (Refusal & { status: number });

/**
 * A purchase still owed, taken at the counter by the method staff chose (none preselected): marked paid once, under
 * the booking's lock, on its receipt. Money paid on a page for it afterwards is owed back (`claimAddonPurchase`).
 */
export async function collectAddonPurchase(id: number, venueId: number, method: unknown, staff: { id: number | null; name: string }): Promise<CollectResult> {
  if (typeof method !== "string" || !(COUNTER_METHODS as readonly string[]).includes(method)) return refuse("XA_METHOD", { methods: COUNTER_METHODS.join(", ") }, 400);
  const db = getDb();
  const done = await withTransaction(async () => {
    await lockBookingOfPurchase(id);
    const p = (await db
      .prepare("SELECT p.venue_id, p.status, b.status AS booking_status FROM addon_purchases p JOIN bookings b ON b.id = p.booking_id WHERE p.id = ?")
      .get(id)) as { venue_id: number; status: PurchaseStatus; booking_status: string } | undefined;
    if (!p || p.venue_id !== venueId) return refuse("XA_NOT_FOUND", undefined, 404);
    if (p.status !== "owed" || p.booking_status !== "confirmed") return refuse("XA_NOTHING_OWED");
    await db
      .prepare("UPDATE addon_purchases SET status = 'paid', paid_via = ?, paid_at = now(), admin_id = ?, admin_name = ? WHERE id = ? AND status = 'owed'")
      .run(method, staff.id, staff.name, id);
    return null;
  });
  if (done) return done;
  await receiptAddonPurchase(id);
  return { ok: true, purchase: (await purchaseById(id))! };
}

/**
 * Taking off extras added and not yet paid: by whoever added them before the booking starts (the customer their own, a
 * player theirs), or by the desk. Their rentals are free for others again. Nothing paid is undone here: a paid
 * purchase goes back only with the booking or the player's place.
 */
export async function removeAddonPurchase(
  id: number,
  by: { kind: "customer"; bookingId: number } | { kind: "player"; userId: number } | { kind: "desk"; venueId: number }
): Promise<{ ok: true } | (Refusal & { status: number })> {
  const db = getDb();
  return withTransaction(async () => {
    await lockBookingOfPurchase(id);
    const p = (await db
      .prepare(
        `SELECT p.booking_id, p.venue_id, p.status, p.game_player_id, gp.user_id AS player_user, b.date, b.start_min, v.time_zone, v.lat, v.lng
           FROM addon_purchases p JOIN bookings b ON b.id = p.booking_id JOIN venues v ON v.id = p.venue_id
           LEFT JOIN open_game_players gp ON gp.id = p.game_player_id WHERE p.id = ?`
      )
      .get(id)) as
      | { booking_id: number; venue_id: number; status: PurchaseStatus; game_player_id: number | null; player_user: number | null; date: string; start_min: number; time_zone: string | null; lat: number | null; lng: number | null }
      | undefined;
    const mine =
      !!p &&
      (by.kind === "desk"
        ? p.venue_id === by.venueId
        : by.kind === "customer"
          ? p.booking_id === by.bookingId && p.game_player_id === null
          : p.player_user === by.userId);
    if (!p || !mine) return refuse("XA_NOT_FOUND", undefined, 404);
    if (p.status !== "owed") return refuse("XA_PAID_STAYS");
    if (by.kind !== "desk" && isPastSlot(p.date, p.start_min / 60, venueZoneOf(p))) return refuse("XA_STARTED");
    await db.prepare("UPDATE addon_purchases SET status = 'cancelled', cancelled_at = now() WHERE id = ? AND status = 'owed'").run(id);
    return { ok: true as const };
  });
}

// ------------------------------------------------------------ given back

/** The share of a purchase that goes back when the booking is cancelled with `share` of it: a player's is theirs in full. */
const shareOf = (p: Pick<PurchaseRow, "game_player_id">, share: number) => (p.game_player_id !== null ? 1 : Math.min(1, share));

async function paidOn(bookingId: number, gamePlayerId?: number): Promise<PurchaseRow[]> {
  return (await getDb()
    .prepare(`${SELECT} WHERE p.booking_id = ? AND p.status = 'paid' AND p.amount > 0${gamePlayerId !== undefined ? " AND p.game_player_id = ?" : ""} ORDER BY p.id`)
    .all(bookingId, ...(gamePlayerId !== undefined ? [gamePlayerId] : []))) as PurchaseRow[];
}

const isCounter = (via: string | null): via is CounterMethod => (COUNTER_METHODS as readonly string[]).includes(via ?? "");

async function giveBack(rows: PurchaseRow[], share: number, backAs?: string): Promise<void> {
  const db = getDb();
  for (const p of rows) {
    const s = shareOf(p, share);
    if (s <= 0) continue;
    await creditReceipt(addonSource(p.id), s < 1 ? "receipt.why.lateCancelled" : "receipt.why.cancelled", s, undefined, isCounter(p.paid_via) ? backAs : undefined);
    // Paid online: that share owed back on its payment, once however often this runs.
    if (p.paid_via === "online" && p.payment_id !== null)
      await db
        .prepare("UPDATE online_payments SET refund_due = GREATEST(refund_due, LEAST(amount, ?)) WHERE id = ? AND status = 'paid'")
        .run(roundMoney(Number(p.amount) * s), p.payment_id);
  }
}

/**
 * The booking cancelled, `share` of it given back (lib/store.ts `refundBooking`): extras still owed are no longer owed;
 * each paid purchase's receipt credited by the same share (a player's in full), said given back as stored credit where
 * staff chose so (`backAs`), and one paid online owed back on its payment. Money taken at the counter goes back by
 * `oweAddonPurchases` or `payOutAddonPurchases`.
 */
export async function addonPurchasesCancelled(bookingId: number, share: number, backAs?: string): Promise<void> {
  await getDb().prepare("UPDATE addon_purchases SET status = 'cancelled', cancelled_at = now() WHERE booking_id = ? AND status = 'owed'").run(bookingId);
  await giveBack(await paidOn(bookingId), share, backAs);
}

/**
 * A player out of the game before it starts (they left, or were taken off: lib/games.ts): their extras still owed are
 * no longer owed, and those paid go back in full, as their share does: online owed back on the payment, at the counter
 * on the counter list. The host's booking is not changed.
 */
export async function playerLeftGame(gamePlayerId: number): Promise<void> {
  const db = getDb();
  await db.prepare("UPDATE addon_purchases SET status = 'cancelled', cancelled_at = now() WHERE game_player_id = ? AND status = 'owed'").run(gamePlayerId);
  const rows = (await db.prepare(`${SELECT} WHERE p.game_player_id = ? AND p.status = 'paid' AND p.amount > 0 ORDER BY p.id`).all(gamePlayerId)) as PurchaseRow[];
  if (rows.length === 0) return;
  await giveBack(rows, 1);
  for (const p of rows) {
    if (!isCounter(p.paid_via)) continue;
    await db
      .prepare(
        `INSERT INTO counter_refunds_owed (venue_id, booking_id, amount, via, cause, addon_purchase_id) VALUES (?, ?, ?, ?, 'place_withdrawn', ?)
         ON CONFLICT DO NOTHING`
      )
      .run(p.venue_id, p.booking_id, roundMoney(Number(p.amount)), p.paid_via, p.id);
  }
  // Given back, however it was paid: the place it was for is gone, so its rentals are free for others again.
  await db.prepare("UPDATE addon_purchases SET status = 'given_back', cancelled_at = now() WHERE game_player_id = ? AND status = 'paid'").run(gamePlayerId);
}

/**
 * What cancelling the booking would give back of extras added afterwards and taken at the counter (before the venue's
 * late share): the customer's own, which follow the booking's terms, and players', which go back in full.
 */
export async function addonPurchasesToGiveBack(bookingId: number): Promise<{ customer: number; players: number; earliestPaidAt: string | null }> {
  const rows = (await paidOn(bookingId)).filter((p) => isCounter(p.paid_via));
  const sum = (list: PurchaseRow[]) => roundMoney(list.reduce((s, p) => s + Number(p.amount), 0));
  const at = rows.map((r) => (r.paid_at instanceof Date ? r.paid_at.toISOString() : String(r.paid_at)));
  return { customer: sum(rows.filter((p) => p.game_player_id === null)), players: sum(rows.filter((p) => p.game_player_id !== null)), earliestPaidAt: at.sort()[0] ?? null };
}

/**
 * In a cancellation's transaction where nobody stands at the till (the customer's own, the venue's causes; ADR 0074):
 * each purchase's counter money, less the venue's late share where it applies (`share`), written down as owed back at
 * the counter by the method it was taken, a row of its own. Once each.
 */
export async function oweAddonPurchases(bookingId: number, share: number, cause: string): Promise<void> {
  for (const p of await paidOn(bookingId)) {
    if (!isCounter(p.paid_via)) continue;
    const amount = roundMoney(Number(p.amount) * shareOf(p, share));
    if (amount <= 0) continue;
    await getDb()
      .prepare(
        `INSERT INTO counter_refunds_owed (venue_id, booking_id, amount, via, cause, addon_purchase_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`
      )
      .run(p.venue_id, bookingId, amount, p.paid_via, cause, p.id);
  }
}

/** Who settles: recorded with each payout or credit. */
export interface SettlingStaff {
  id: number | null;
  name: string;
}

async function giveAsCredit(p: Pick<PurchaseRow, "user_id" | "venue_id" | "booking_id">, amount: number, staff: SettlingStaff): Promise<boolean> {
  if (p.user_id === null) return false;
  const b = (await getDb().prepare("SELECT code FROM bookings WHERE id = ?").get(p.booking_id)) as { code: string };
  await getDb()
    .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id, admin_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(p.user_id, amount, ...withPhrase(said("srv.wallet.refund", { code: b.code })), p.booking_id, creditScope() === "venue" ? p.venue_id : null, staff.id);
  return true;
}

async function creditNoteOf(id: number): Promise<number | null> {
  const row = (await getDb()
    .prepare(
      `SELECT n.id FROM receipts r JOIN receipts n ON n.kind = 'credit_note' AND n.credits_id = r.id
        WHERE r.kind = 'receipt' AND r.source = ? ORDER BY n.id LIMIT 1`
    )
    .get(addonSource(id))) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

async function payOut(p: { id: number; venueId: number; bookingId: number; amount: number; via: CounterMethod | null }, keptPercent: number | null, staff: SettlingStaff): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO counter_payouts (venue_id, booking_id, credit_note_id, amount, via, kept_percent, admin_id, admin_name, addon_purchase_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(p.venueId, p.bookingId, await creditNoteOf(p.id), p.amount, p.via, keptPercent, staff.id, staff.name, p.id);
}

/**
 * Staff cancelling the booking at the desk (lib/counter-refunds.ts `staffCancel`), after the receipts were credited:
 * each purchase's counter money, less the venue's late share where it applies, handed back by the method it was taken
 * (a payout naming it and its credit note), or given as stored credit to whoever bought it where staff chose so.
 */
export async function payOutAddonPurchases(
  bookingId: number,
  outcome: "back" | "credit" | "keep",
  share: number,
  keptPercent: number | null,
  staff: SettlingStaff
): Promise<{ paidOut: number; credited: number }> {
  let paidOut = 0;
  let credited = 0;
  for (const p of await paidOn(bookingId)) {
    if (!isCounter(p.paid_via)) continue;
    const s = shareOf(p, share);
    const amount = roundMoney(Number(p.amount) * s);
    if (amount <= 0) continue;
    if (outcome === "credit" && (await giveAsCredit(p, amount, staff))) credited += amount;
    else {
      await payOut({ id: p.id, venueId: p.venue_id, bookingId, amount, via: p.paid_via }, s < 1 ? keptPercent : null, staff);
      paidOut += amount;
    }
  }
  return { paidOut: roundMoney(paidOut), credited: roundMoney(credited) };
}

/**
 * A purchase's counter money owed back, settled by staff in the claiming transaction (lib/counter-refunds.ts
 * `settleOwed`): handed back (a payout naming it, on the credit note written when it was cancelled; by `via` where the
 * customer agreed to another way), or given as stored credit on the buyer's account. The credit note is never rewritten.
 */
export async function settleAddonPurchaseOwed(
  owed: { id: number; bookingId: number; amount: number },
  outcome: "back" | "credit",
  staff: SettlingStaff,
  via: CounterMethod | null
): Promise<{ paidOut?: { amount: number; via: CounterMethod | null }; credited?: number }> {
  const row = (await getDb().prepare(`${SELECT} WHERE p.id = (SELECT addon_purchase_id FROM counter_refunds_owed WHERE id = ?)`).get(owed.id)) as PurchaseRow | undefined;
  if (!row) throw new Error("addon purchase row missing");
  if (outcome === "credit" && (await giveAsCredit(row, owed.amount, staff))) return { credited: owed.amount };
  await payOut({ id: row.id, venueId: row.venue_id, bookingId: owed.bookingId, amount: owed.amount, via }, null, staff);
  return { paidOut: { amount: owed.amount, via } };
}

/**
 * Extras added after booking in a period, played then: how many purchases were paid and what their receipts hold, net of
 * the credit notes on them. Outside the booking figures, as counter sales are (lib/reports.ts `venueReport`).
 */
export async function addonPurchaseTakings(venueId: number, from: string, to: string): Promise<{ purchases: number; collected: number }> {
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(*)::int AS n,
              COALESCE(SUM(r.total - COALESCE((SELECT SUM(n.total) FROM receipts n WHERE n.kind = 'credit_note' AND n.credits_id = r.id), 0)), 0)::float AS net
         FROM addon_purchases p JOIN bookings b ON b.id = p.booking_id
         JOIN receipts r ON r.kind = 'receipt' AND r.source = 'addon:' || p.id
        WHERE p.venue_id = ? AND b.date BETWEEN ? AND ? AND NOT b.test`
    )
    .get(venueId, from, to)) as { n: number; net: number };
  return { purchases: Number(row.n), collected: roundMoney(Number(row.net)) };
}

/** The booking a purchase's receipt was written for (lib/accounting.ts, lib/receipt-names.ts). */
export const BOOKING_OF_ADDON_SQL = "SELECT booking_id AS id FROM addon_purchases WHERE id = ?";

/** What a buyer is shown: what the venue offers for the booking's hours, what they added already, and whether more may be added. */
export interface ExtrasState {
  bookingId: number;
  bookingCode: string;
  /** Extras may be added now (the booking stands and has not started; for the desk, not ended). */
  open: boolean;
  /** Paid online where the venue takes payment online; else at the counter. */
  payOnline: boolean;
  offered: { id: number; name: string; kind: "rental" | "sale"; price: number; left: number | null }[];
  purchases: AddonPurchaseView[];
}

export async function extrasState(bookingId: number, whose: "all" | "customer" | { gamePlayerId: number }, desk = false): Promise<ExtrasState | null> {
  const b = (await getDb()
    .prepare(
      `SELECT b.id, b.code, b.status, b.date, b.start_min, b.end_min, b.sport, c.venue_id, v.time_zone, v.lat, v.lng
         FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id WHERE b.id = ?`
    )
    .get(bookingId)) as
    | { id: number; code: string; status: string; date: string; start_min: number; end_min: number; sport: Sport; venue_id: number; time_zone: string | null; lat: number | null; lng: number | null }
    | undefined;
  if (!b) return null;
  const zone = venueZoneOf(b);
  const open = b.status === "confirmed" && !isPastSlot(b.date, (desk ? b.end_min : b.start_min) / 60, zone);
  const list = open ? await offered(b.venue_id, b.sport, b.date, { start: b.start_min, end: b.end_min }) : [];
  const { takesPaymentOnline } = await import("./payments");
  return {
    bookingId: b.id,
    bookingCode: b.code,
    open,
    payOnline: await takesPaymentOnline(b.venue_id),
    offered: list.map((a) => ({ id: a.id, name: a.name, kind: a.kind, price: a.price, left: a.left ?? null })),
    purchases: await purchasesOn(b.id, whose),
  };
}

/** The open-game place a signed-in player holds in a game, and the booking under it. */
export async function playerPlace(gameId: number, userId: number): Promise<{ bookingId: number; gamePlayerId: number } | null> {
  const row = (await getDb()
    .prepare(
      `SELECT g.booking_id, p.id FROM open_game_players p JOIN open_games g ON g.id = p.game_id
        WHERE g.id = ? AND p.user_id = ? AND p.status = 'accepted' AND g.status <> 'cancelled' AND g.booking_id IS NOT NULL`
    )
    .get(gameId, userId)) as { booking_id: number; id: number } | undefined;
  return row ? { bookingId: Number(row.booking_id), gamePlayerId: Number(row.id) } : null;
}
