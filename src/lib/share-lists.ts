import { getDb, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { contactDetail } from "./messages";
import { money, roundMoney } from "./region";
import { getBookingById, userBooking } from "./store";
import type { Booking, Refusal } from "./types";
import { MOST_FRIENDS, NAME_MAX, shareSums, type ShareLine } from "./share-lists-shared";

/**
 * Who owes you: a booker's own, private list of the friends who owe them a share of a booking they paid in full
 * (docs/features/payments-and-credit.md#who-owes-you-your-own-list; the owner's brief of 12 December 2026, item 18).
 *
 * A note the booker keeps, and nothing more. Each line is a name or nickname with an amount (split equally, or as the
 * booker adjusts it); the booker marks a share received and can undo it, and sees what is still to collect.
 *
 * - **It moves no money.** No payment is begun, nobody is asked, reminded or sent anything, and no wallet, debt or
 *   ledger of the venue's is written. The booking's payment status, receipts, refunds and shares
 *   (`bookings.shares_paid`, lib/splits.ts, lib/games.ts) are never read for anything but what is shown here, and
 *   never changed. No staff screen or venue export reads it.
 * - **For the booker only.** Every read and write is by the signed-in account that made it; nobody else's data is in
 *   it, and a friend on it is a name the booker typed, never an account. Numbers and email addresses are refused in
 *   names, so it stays a list of names.
 * - **Only for court time the account paid for in full, in money**: confirmed and paid, not with a pass, not on a
 *   company account, not a class place. Never for a booking that is an open game or looking for an opponent (strangers
 *   play there, and B113 keeps a court paid in full from taking shares through the app): while a game or a listing is
 *   on the booking, an existing list is put aside, unchanged and not editable.
 * - **Nothing received changes silently.** A line marked received keeps its name and amount until the booker undoes the
 *   mark. When the booking is cancelled, or what it costs the booker changes (a move, time added, a price adjustment), the
 *   list says so and the booker decides: the amounts on it never follow by themselves.
 *
 * Exported with the account's data and deleted with the account (lib/privacy.ts), and 730 days after the booking's
 * date, as the names on bookings are (`bookingIdentityDays`).
 */

export type { ShareLine } from "./share-lists-shared";

/** One friend's line, as saved. */
export interface ShareEntry {
  id: number;
  name: string;
  amount: number;
  received: boolean;
  /** When the booker marked it received; null while not. */
  receivedAt: string | null;
}

export interface ShareListView {
  bookingId: number;
  /** What the list shares out: what the booking cost the booker when they made it, or when they last took its new amount. */
  basis: number;
  entries: ShareEntry[];
  toCollect: number;
  received: number;
  /** The booker's own part: `basis` less every friend's share. */
  yours: number;
  /** The booking no longer matches the list: cancelled, or what it costs the booker is now `amountNow`. Said, never applied. */
  changed: { cancelled: boolean; amountNow: number | null };
  /** Paid to the venue by friends through *Split the cost* (their own receipts): not on this list, said apart. */
  paidThroughSplit: number;
  /** Put aside while the booking is an open game, or looking for an opponent: shown, never changed. */
  aside: "game" | "opponent" | null;
}

/** A booking's list as the account page holds it: the list, if any; whether one may be started; what it costs the booker now, and what friends paid through *Split the cost*. */
export interface ShareListState {
  list: ShareListView | null;
  may: boolean;
  paid: number;
  paidThroughSplit: number;
}

export type ShareListResult = { ok: true; list: ShareListView | null } | (Refusal & { status: number });

function refused(status: number, refusal: Refusal): Refusal & { status: number } {
  return { ...refusal, status };
}

/** Whether the booking is an open game (not called off), or is looking for, or has, an opposing team. */
async function asideOf(bookingId: number): Promise<"game" | "opponent" | null> {
  const db = getDb();
  if (await db.prepare("SELECT 1 FROM open_games WHERE booking_id = ? AND status <> 'cancelled'").get(bookingId)) return "game";
  if (await db.prepare("SELECT 1 FROM opponent_listings WHERE booking_id = ? AND status IN ('open', 'matched')").get(bookingId)) return "opponent";
  return null;
}

/** Friends' shares paid to the venue on their own receipts (a split's or a game's), the booker's own deposit not counted. */
function paidByOthers(b: Pick<Booking, "sharesPaid" | "depositPaid">): number {
  return roundMoney(Math.max(0, (b.sharesPaid ?? 0) - (b.depositPaid ?? 0)));
}

/**
 * What the booking costs the booker themselves: its price less what friends paid the venue directly. On a booking paid in
 * full, what they paid; once time or an extra is added and not yet paid, what they will have paid.
 */
export function bookerPaid(b: Pick<Booking, "totalPrice" | "sharesPaid" | "depositPaid">): number {
  return roundMoney(Math.max(0, b.totalPrice - paidByOthers(b)));
}

/** Why no list may be started on this booking now, if none may; `aside` is what `asideOf` found. */
function startRefusal(b: Booking, aside: "game" | "opponent" | null): Refusal | null {
  if (aside) return refuse("SHARE_LIST_GAME");
  if (b.status !== "confirmed" || b.classId !== null || (b.accountId ?? null) !== null || b.paidVia === "pass") return refuse("SHARE_LIST_NOT_OFFERED");
  if (b.paymentStatus !== "paid") return refuse("SHARE_LIST_UNPAID");
  if (bookerPaid(b) <= 0) return refuse("SHARE_LIST_NOT_OFFERED");
  return null;
}

type ListRow = { id: number; booking_id: number; basis: number | string };
type EntryRow = { id: number; list_id: number; name: string; amount: number | string; received_at: string | Date | null };

function iso(v: string | Date | null): string | null {
  return v === null ? null : v instanceof Date ? v.toISOString() : String(v);
}

function viewOf(list: ListRow, rows: EntryRow[], b: Booking, aside: "game" | "opponent" | null): ShareListView {
  const basis = Number(list.basis);
  const entries: ShareEntry[] = rows.map((r) => ({ id: r.id, name: r.name, amount: Number(r.amount), received: r.received_at !== null, receivedAt: iso(r.received_at) }));
  const cancelled = b.status !== "confirmed";
  const now = bookerPaid(b);
  return {
    bookingId: list.booking_id,
    basis,
    entries,
    ...shareSums(basis, entries),
    changed: { cancelled, amountNow: !cancelled && now !== basis ? now : null },
    paidThroughSplit: paidByOthers(b),
    aside,
  };
}

async function entriesOf(listIds: number[]): Promise<EntryRow[]> {
  if (listIds.length === 0) return [];
  return (await getDb()
    .prepare("SELECT id, list_id, name, amount, received_at FROM share_list_entries WHERE list_id = ANY(?::int[]) ORDER BY list_id, position, id")
    .all(listIds)) as EntryRow[];
}

async function listRow(userId: number, bookingId: number, lock = false): Promise<ListRow | undefined> {
  return (await getDb()
    .prepare(`SELECT id, booking_id, basis FROM share_lists WHERE user_id = ? AND booking_id = ?${lock ? " FOR UPDATE" : ""}`)
    .get(userId, bookingId)) as ListRow | undefined;
}

async function readView(userId: number, bookingId: number): Promise<ShareListView | null> {
  const list = await listRow(userId, bookingId);
  if (!list) return null;
  const b = (await getBookingById(bookingId))!;
  return viewOf(list, await entriesOf([list.id]), b, await asideOf(bookingId));
}

/**
 * The account's list on this booking, and whether one may be started now. Null for a booking that is not the
 * account's and carries no list of its own (a 404 for anybody else's).
 */
export async function shareListFor(userId: number, bookingId: number): Promise<ShareListState | null> {
  const list = await readView(userId, bookingId);
  const b = await userBooking(userId, bookingId);
  if (!list && !b) return null;
  const booking = b ?? (await getBookingById(bookingId))!;
  return { list, may: !list && !!b && startRefusal(b, await asideOf(bookingId)) === null, paid: bookerPaid(booking), paidThroughSplit: paidByOthers(booking) };
}

/**
 * The account's lists on these bookings of its own (lib/account-summary.ts), in a fixed number of queries: by
 * booking, the list (if any) and whether one may be started.
 */
export async function shareListsForAccount(userId: number, bookings: (Booking & { openGameId?: number | null })[]): Promise<Map<number, ShareListState>> {
  const out = new Map<number, ShareListState>();
  if (bookings.length === 0) return out;
  const db = getDb();
  const ids = bookings.map((b) => b.id);
  const lists = (await db.prepare("SELECT id, booking_id, basis FROM share_lists WHERE user_id = ? AND booking_id = ANY(?::int[])").all(userId, ids)) as ListRow[];
  const listed = (await db
    .prepare("SELECT DISTINCT booking_id FROM opponent_listings WHERE booking_id = ANY(?::int[]) AND status IN ('open', 'matched')")
    .all(ids)) as { booking_id: number }[];
  const opponent = new Set(listed.map((r) => r.booking_id));
  const entries = await entriesOf(lists.map((l) => l.id));
  for (const b of bookings) {
    const aside = b.openGameId ? "game" : opponent.has(b.id) ? "opponent" : null;
    const list = lists.find((l) => l.booking_id === b.id);
    const money = { paid: bookerPaid(b), paidThroughSplit: paidByOthers(b) };
    if (list) out.set(b.id, { list: viewOf(list, entries.filter((e) => e.list_id === list.id), b, aside), may: false, ...money });
    else if (startRefusal(b, aside) === null) out.set(b.id, { list: null, may: true, ...money });
  }
  return out;
}

/** The lines as sent, checked: names, no contact details, amounts in cents, together no more than `basis`. */
function readLines(raw: unknown, basis: number): ShareLine[] | Refusal {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MOST_FRIENDS) return refuse("SHARE_LIST_ENTRIES", { n: MOST_FRIENDS, max: NAME_MAX });
  const lines: ShareLine[] = [];
  let sum = 0;
  for (const item of raw as unknown[]) {
    const o = (item ?? {}) as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.replace(/\s+/g, " ").trim() : "";
    if (name.length < 1 || name.length > NAME_MAX) return refuse("SHARE_LIST_ENTRIES", { n: MOST_FRIENDS, max: NAME_MAX });
    if (contactDetail(name)) return refuse("SHARE_LIST_CONTACT");
    const amount = typeof o.amount === "number" ? o.amount : Number.NaN;
    if (!Number.isFinite(amount) || amount < 0 || Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6 || amount > basis)
      return refuse("SHARE_LIST_AMOUNTS", { paid: money(basis) });
    sum += Math.round(amount * 100);
    const id = typeof o.id === "number" && Number.isInteger(o.id) ? o.id : undefined;
    lines.push({ id, name, amount });
  }
  if (sum > Math.round(basis * 100)) return refuse("SHARE_LIST_AMOUNTS", { paid: money(basis) });
  return lines;
}

/**
 * Make the account's list on its booking, or change it: the friends' lines in order (`[{ id?, name, amount }]`). A
 * line marked received must come back exactly as it is (undo the mark to change it); a line left out that is not
 * received is taken off; a line without an id (or with one not on this list) is added. Starting one needs a booking of
 * the account's own paid in full (`startRefusal`); changing one is refused only while it is put aside.
 */
export async function saveShareList(userId: number, bookingId: number, rawLines: unknown): Promise<ShareListResult> {
  return withTransaction(async () => {
    const db = getDb();
    let list = await listRow(userId, bookingId, true);
    const b = list ? await getBookingById(bookingId) : await userBooking(userId, bookingId);
    if (!b) return refused(404, refuse("BOOKING_NOT_FOUND"));
    const aside = await asideOf(bookingId);
    if (list && aside) return refused(409, refuse("SHARE_LIST_GAME"));
    if (!list) {
      const bar = startRefusal(b, aside);
      if (bar) return refused(409, bar);
    }
    const basis = list ? Number(list.basis) : bookerPaid(b);
    const lines = readLines(rawLines, basis);
    if (!Array.isArray(lines)) return refused(400, lines);
    if (!list) {
      // Two first saves at once make one list: the second finds the first's row and changes it instead.
      await db
        .prepare("INSERT INTO share_lists (user_id, booking_id, basis) VALUES (?, ?, ?) ON CONFLICT (user_id, booking_id) DO NOTHING")
        .run(userId, bookingId, basis);
      list = (await listRow(userId, bookingId, true))!;
    }
    const existing = await entriesOf([list.id]);
    const byId = new Map(existing.map((e) => [e.id, e]));
    for (const e of existing) {
      if (e.received_at === null) continue;
      const kept = lines.find((l) => l.id === e.id);
      if (!kept || kept.name !== e.name || Math.round(kept.amount * 100) !== Math.round(Number(e.amount) * 100))
        return refused(409, refuse("SHARE_LIST_RECEIVED"));
    }
    const keep = new Set(lines.filter((l) => l.id !== undefined && byId.has(l.id)).map((l) => l.id!));
    for (const e of existing) if (!keep.has(e.id)) await db.prepare("DELETE FROM share_list_entries WHERE id = ?").run(e.id);
    for (const [position, l] of lines.entries()) {
      if (l.id !== undefined && keep.has(l.id))
        await db.prepare("UPDATE share_list_entries SET position = ?, name = ?, amount = ? WHERE id = ?").run(position, l.name, l.amount, l.id);
      else await db.prepare("INSERT INTO share_list_entries (list_id, position, name, amount) VALUES (?, ?, ?, ?)").run(list.id, position, l.name, l.amount);
    }
    await db.prepare("UPDATE share_lists SET updated_at = now() WHERE id = ?").run(list.id);
    return { ok: true, list: await readView(userId, bookingId) };
  });
}

/** Mark one friend's share received (`received: true`) or undo the mark. Only the booker's own list; refused while it is put aside. */
export async function markShare(userId: number, bookingId: number, entryId: unknown, received: unknown): Promise<ShareListResult> {
  if (!Number.isInteger(entryId) || typeof received !== "boolean") return refused(400, refuse("SHARE_LIST_GONE"));
  return withTransaction(async () => {
    const db = getDb();
    const list = await listRow(userId, bookingId, true);
    if (!list) return refused(404, refuse("SHARE_LIST_GONE"));
    if (await asideOf(bookingId)) return refused(409, refuse("SHARE_LIST_GAME"));
    const done = await db
      .prepare(
        `UPDATE share_list_entries SET received_at = ${received ? "COALESCE(received_at, now())" : "NULL"} WHERE id = ? AND list_id = ?`
      )
      .run(entryId, list.id);
    if (done.changes === 0) return refused(404, refuse("SHARE_LIST_GONE"));
    await db.prepare("UPDATE share_lists SET updated_at = now() WHERE id = ?").run(list.id);
    return { ok: true, list: await readView(userId, bookingId) };
  });
}

/**
 * The booker takes the booking's new amount for their list, having seen it (`amount`, what the list said it is now):
 * only the total shared out changes; every friend's line, received or not, stays as it is for the booker to adjust.
 * Refused if the booking has moved on again since, or was cancelled.
 */
export async function takeNewAmount(userId: number, bookingId: number, amount: unknown): Promise<ShareListResult> {
  return withTransaction(async () => {
    const db = getDb();
    const list = await listRow(userId, bookingId, true);
    if (!list) return refused(404, refuse("SHARE_LIST_GONE"));
    if (await asideOf(bookingId)) return refused(409, refuse("SHARE_LIST_GAME"));
    const b = (await getBookingById(bookingId))!;
    const now = bookerPaid(b);
    if (b.status !== "confirmed" || typeof amount !== "number" || roundMoney(amount) !== now) return refused(409, refuse("SHARE_LIST_MOVED"));
    await db.prepare("UPDATE share_lists SET basis = ?, updated_at = now() WHERE id = ?").run(now, list.id);
    return { ok: true, list: await readView(userId, bookingId) };
  });
}

/** The booker deletes their list, every line with it. Whether or not there was one. */
export async function deleteShareList(userId: number, bookingId: number): Promise<void> {
  await getDb().prepare("DELETE FROM share_lists WHERE user_id = ? AND booking_id = ?").run(userId, bookingId);
}

/** For *Download my data*: every list the account keeps, with each line as saved. */
export async function shareListsExport(userId: number): Promise<{ booking: string; venue: string; date: string; amount: number; made_at: string; friends: { name: string; amount: number; received_at: string | null }[] }[]> {
  const db = getDb();
  const lists = (await db
    .prepare(
      `SELECT s.id, b.code AS booking, v.name AS venue, b.date, s.basis, s.created_at FROM share_lists s
         JOIN bookings b ON b.id = s.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE s.user_id = ? ORDER BY s.created_at, s.id`
    )
    .all(userId)) as { id: number; booking: string; venue: string; date: string; basis: number | string; created_at: string | Date }[];
  const entries = await entriesOf(lists.map((l) => l.id));
  return lists.map((l) => ({
    booking: l.booking,
    venue: l.venue,
    date: l.date,
    amount: Number(l.basis),
    made_at: iso(l.created_at)!,
    friends: entries.filter((e) => e.list_id === l.id).map((e) => ({ name: e.name, amount: Number(e.amount), received_at: iso(e.received_at) })),
  }));
}
