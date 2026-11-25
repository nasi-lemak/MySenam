import { getDb, withTransaction } from "./db";
import type { Admin } from "./admin-auth";
import { inSameBusiness } from "./branches";
import { isLocale, translator, type Locale, type Phrase } from "./i18n";
import { linkIn } from "./link-locale";
import { creditScope } from "./mode";
import { accountLocale, baseUrl, enqueue } from "./outbox";
import { money, roundMoney } from "./region";
import { siteName } from "./site";
import { said, withPhrase } from "./staff-text";
import { isValidDateString, todayISO } from "./time";
import type { Booking } from "./types";

/**
 * Closing a venue for good (ADR 0093; docs/product/marketplace.md#closing-a-venue-for-good; DEC-03 option (a), decided by the team on
 * 25 November 2026, the owner having delegated it).
 *
 * - **Started by the platform owner**, on their own or at the venue's request (a manager asks from the dashboard: `requestCloseDown`),
 *   with a closing date (`venues.closed_at`, the venue's last day open, today or later by the venue's clock) and a reason.
 * - **From then nothing new is sold** (lib/venue-closing.ts: bookings, sign-ups, memberships, passes, entries, credit and vouchers are
 *   refused with `VC_CLOSING`), the venue leaves every public list and its page says it is closing; what is booked up to the closing date
 *   stands. Memberships that renew themselves at the gateway are stopped (the membership in force runs on), and no venue invoice is raised
 *   for a month that begins after the closing date (lib/billing.ts).
 * - **Customers are told once**, by email (`venue_closing_notice`), what happens to what they hold there.
 * - **What the venue owes is listed by type**, read from the tables that hold it (`closeDownLines`), and settled with the existing cancel,
 *   void and refund paths, never a new way of moving money: bookings after the date cancelled by the venue and refunded in full
 *   (`venueCancel`, `cancelClassAndTell`, `refundCancelled`); memberships voided with their unused whole months from the closing date
 *   (`voidMembership`, `oweBackMembership`); passes voided with their unused entries at the price paid for each (`voidPass`, `oweBackPass`);
 *   refunds owed online sent through the gateway while it is connected (`refundOnline`), otherwise marked refunded by hand under *Refunds
 *   owed*. Stored credit the venue owes is refunded in money outside the app and recorded per customer with a note
 *   (`recordCreditRefunded`). A line can also be marked settled with a reason (`markLineSettled`).
 * - **Marked closed** after the closing date, once every line is settled: customers see that it has closed, its records stay for the
 *   retention period, and credit, passes and memberships there no longer keep an account from being erased (lib/privacy.ts).
 *
 * The platform never moves money itself: where the money sits with the venue's own gateway account, the refund is the venue's, made
 * through that account. Whether Malaysian consumer law asks more (notice, refund timing) is not settled here (known limitations).
 */

export const CLOSE_LINES = ["bookings", "credit", "passes", "memberships", "entries", "refunds", "invoices"] as const;
export type CloseLine = (typeof CLOSE_LINES)[number];
export const isCloseLine = (x: unknown): x is CloseLine => typeof x === "string" && (CLOSE_LINES as readonly string[]).includes(x);

/** Lines settled by an action here; the others are settled where they live (entries, invoices) and then marked. */
export const SETTLED_HERE: readonly CloseLine[] = ["bookings", "passes", "memberships", "refunds"];

type Staff = Pick<Admin, "id" | "name"> & { role?: Admin["role"] };
type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string; vars?: Record<string, string | number>; status?: number };

export interface CloseDownState {
  venueId: number;
  venueName: string;
  /** Not yet live: nothing was ever sold, so there is nothing to close down. */
  draft: boolean;
  /** The closing date (the venue's last day open), or null when no close-down was started. */
  closedAt: string | null;
  closingSince: string | null;
  closingBy: string | null;
  closingReason: string | null;
  closedMarkedAt: string | null;
  closedMarkedBy: string | null;
  /** A manager's request, waiting for the platform owner. */
  request: { at: string; by: string; note: string | null } | null;
  /** The venue's date today. */
  today: string;
  /** Today is after the closing date: memberships, passes and credit are settled, and the venue may be marked closed. */
  afterClosingDate: boolean;
  /** Nothing settled yet and the closing date not passed: the owner may still call it off. */
  mayCallOff: boolean;
}

export interface CloseDownLine {
  line: CloseLine;
  count: number;
  amount: number;
  /** For stored credit: whose it is. `owed`: this venue owes it; `elsewhere`: still valid at another branch; `platform`: the install's. */
  credit?: "owed" | "elsewhere" | "platform";
  settled: { reason: string; by: string; at: string } | null;
  /** Nothing left on it, or marked settled, or (credit) not owed by this venue. */
  done: boolean;
}

export interface CreditHolder {
  userId: number;
  name: string;
  email: string | null;
  balance: number;
}

export interface CloseDownView {
  state: CloseDownState;
  lines: CloseDownLine[];
  /** Customers holding credit this venue owes (the platform owner's to see; empty where it is not owed). */
  holders: CreditHolder[];
  /** Every line done, and after the closing date: it may be marked closed. */
  mayClose: boolean;
}

interface VenueRow {
  id: number;
  name: string;
  phone: string;
  published_at: string | null;
  closed_at: string | null;
  closing_since: string | null;
  closing_settled_at: string | null;
  closing_by: string | null;
  closing_reason: string | null;
  closed_marked_at: string | null;
  closed_marked_by: string | null;
  close_requested_at: string | null;
  close_requested_by: string | null;
  close_request_note: string | null;
}

async function venueRow(venueId: number): Promise<VenueRow | null> {
  return ((await getDb().prepare("SELECT * FROM venues WHERE id = ?").get(venueId)) as VenueRow | undefined) ?? null;
}

async function venueToday(venueId: number): Promise<string> {
  const { venueHours } = await import("./store");
  return todayISO((await venueHours(venueId)).zone);
}

export async function closeDownState(venueId: number): Promise<CloseDownState | null> {
  const v = await venueRow(venueId);
  if (!v) return null;
  const today = await venueToday(venueId);
  return {
    venueId: v.id,
    venueName: v.name,
    draft: v.published_at === null,
    closedAt: v.closed_at,
    closingSince: v.closing_since,
    closingBy: v.closing_by,
    closingReason: v.closing_reason,
    closedMarkedAt: v.closed_marked_at,
    closedMarkedBy: v.closed_marked_by,
    request: v.close_requested_at ? { at: v.close_requested_at, by: v.close_requested_by ?? "", note: v.close_request_note } : null,
    today,
    afterClosingDate: v.closed_at !== null && today > v.closed_at,
    mayCallOff:
      v.closed_at !== null && v.closed_marked_at === null && today <= v.closed_at && v.closing_settled_at === null &&
      !(await getDb().prepare("SELECT 1 FROM venue_close_settled WHERE venue_id = ?").get(venueId)),
  };
}

// ------------------------------------------------------------ asking and starting

/** A venue's manager asks the platform owner to close it (shown to the owner, who is emailed; logged by the route). */
export async function requestCloseDown(venueId: number, note: string, by: Staff): Promise<Result<{ state: CloseDownState }>> {
  const v = await venueRow(venueId);
  if (!v) return { ok: false, error: "Venue not found.", status: 404 };
  if (v.closed_at) return { ok: false, error: "This venue is already closing.", code: "VC_ALREADY", status: 409 };
  const words = note.trim().slice(0, 500);
  await getDb()
    .prepare("UPDATE venues SET close_requested_at = datetime('now'), close_requested_by = ?, close_request_note = ? WHERE id = ?")
    .run(by.name, words || null, venueId);
  const { tellOwnersEach } = await import("./owner-alerts");
  await tellOwnersEach((t) => ({
    subject: t("vc.alert.request.s", { venue: v.name }),
    body: t("vc.alert.request.b", { venue: v.name, who: by.name, note: words || "—" }),
  }));
  return { ok: true, state: (await closeDownState(venueId))! };
}

/**
 * The platform owner starts closing a venue for good on `closedAt` (its last day open). From this moment nothing new is sold there.
 * Memberships that renew themselves are stopped at the gateway (what the gateway refuses is answered, for the owner to stop there);
 * its staff and its customers are told once.
 */
export async function startCloseDown(
  venueId: number,
  input: { closedAt: string; reason: string },
  by: Staff
): Promise<Result<{ state: CloseDownState; told: number; renewalsStopped: number; renewalWarnings: string[] }>> {
  const v = await venueRow(venueId);
  if (!v) return { ok: false, error: "Venue not found.", status: 404 };
  if (v.published_at === null) return { ok: false, error: "A venue that never went live has nothing to close down.", status: 409 };
  if (v.closed_at) return { ok: false, error: "This venue is already closing.", code: "VC_ALREADY", status: 409 };
  if (!isValidDateString(input.closedAt)) return { ok: false, error: "The closing date is a date, YYYY-MM-DD.", status: 400 };
  const today = await venueToday(venueId);
  if (input.closedAt < today) return { ok: false, error: "The closing date cannot be in the past.", status: 400 };
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) return { ok: false, error: "Say why: their staff are told.", status: 400 };
  const started = await getDb()
    .prepare(
      `UPDATE venues SET closed_at = ?, closing_since = ?, closing_by = ?, closing_reason = ?
        WHERE id = ? AND closed_at IS NULL RETURNING id`
    )
    // To the millisecond (UTC, as the database's own stamps): it keys this close-down's notices, so one called off and started again
    // within the same second is still told again.
    .get(input.closedAt, new Date().toISOString().replace("T", " ").slice(0, 23), by.name, reason, venueId);
  if (!started) return { ok: false, error: "This venue is already closing.", code: "VC_ALREADY", status: 409 };

  // Renewals stop: a membership that renews itself is not charged again (the one in force runs on, to be settled at the date).
  const { stopRenewalOf } = await import("./payments");
  const renewing = (await getDb()
    .prepare("SELECT DISTINCT membership_id FROM membership_subscriptions WHERE venue_id = ? AND status = 'active' AND membership_id IS NOT NULL")
    .all(venueId)) as { membership_id: number }[];
  let renewalsStopped = 0;
  const renewalWarnings: string[] = [];
  for (const r of renewing) {
    const why = await stopRenewalOf(r.membership_id);
    if (why) renewalWarnings.push(why);
    else renewalsStopped++;
  }

  const { tellVenueStaffEach } = await import("./owner-alerts");
  await tellVenueStaffEach(venueId, (t) => ({
    subject: t("vc.alert.started.s", { venue: v.name, date: input.closedAt }),
    body: t("vc.alert.started.b", { venue: v.name, date: input.closedAt, why: reason }),
  }));
  const told = await tellClosingCustomers(venueId);
  return { ok: true, state: (await closeDownState(venueId))!, told, renewalsStopped, renewalWarnings };
}

// ------------------------------------------------------------ telling customers

type Holding = "standing" | "after" | "pass" | "membership" | "credit";

/** Whose stored credit this venue's is: the venue's to refund, still valid at another branch, or the install's. */
async function creditStanding(venueId: number): Promise<"owed" | "elsewhere" | "platform"> {
  if (creditScope() !== "venue") return "platform";
  const other = await getDb()
    .prepare(
      `SELECT 1 FROM venues o
        WHERE o.id <> ? AND COALESCE(o.business_id, -o.id) = (SELECT COALESCE(business_id, -id) FROM venues WHERE id = ?)
          AND o.published_at IS NOT NULL AND o.closed_at IS NULL LIMIT 1`
    )
    .get(venueId, venueId);
  return other ? "elsewhere" : "owed";
}

/**
 * Everybody who holds something at the venue a close-down changes, by email, once per close-down (the key is the venue, its closing
 * date and the address): bookings up to the date (they stand), bookings after it (cancelled and refunded), a pass, a membership, or
 * stored credit (refunded in money, or still valid at the business's other branches). An account declared under 18 is not written to,
 * as in the venue's other notices; a guest's booking at the address on it. Answers how many people were written to.
 */
export async function tellClosingCustomers(venueId: number): Promise<number> {
  const db = getDb();
  const v = await venueRow(venueId);
  if (!v?.closed_at) return 0;
  const date = v.closed_at;
  const today = await venueToday(venueId);
  const credit = await creditStanding(venueId);
  const stakes = (await db
    .prepare(
      `SELECT user_id AS "userId", email, locale, kind FROM (
         SELECT b.user_id, b.email, b.locale, CASE WHEN b.date > ? THEN 'after' ELSE 'standing' END AS kind
           FROM bookings b JOIN courts c ON c.id = b.court_id
          WHERE c.venue_id = ? AND b.status = 'confirmed' AND b.date >= ? AND NOT b.test AND b.demo = 0
         UNION ALL
         SELECT p.user_id, NULL, NULL, 'pass' FROM passes p
          WHERE p.venue_id = ? AND p.status = 'active' AND p.user_id IS NOT NULL AND p.expires_on > ?
            AND p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0) > 0
         UNION ALL
         SELECT m.user_id, NULL, NULL, 'membership' FROM memberships m
          WHERE m.venue_id = ? AND m.status = 'active' AND m.user_id IS NOT NULL AND m.expires_on > ?
         UNION ALL
         SELECT w.user_id, NULL, NULL, 'credit' FROM wallet_entries w
          WHERE ${credit === "platform" ? "FALSE" : inSameBusiness("w.venue_id")} GROUP BY w.user_id HAVING SUM(w.amount) > 0
       ) s`
    )
    .all(date, venueId, today, venueId, date, venueId, date, ...(credit === "platform" ? [] : [venueId]))) as {
    userId: number | null;
    email: string | null;
    locale: string | null;
    kind: Holding;
  }[];
  const { declaredAdult } = await import("./player-profiles");
  const accounts = new Map<number, { email: string; locale: Locale } | null>();
  for (const id of new Set(stakes.filter((s) => s.userId !== null).map((s) => s.userId as number))) {
    const user = (await db.prepare("SELECT email FROM users WHERE id = ?").get(id)) as { email: string | null } | undefined;
    accounts.set(id, user?.email && (await declaredAdult(id)) !== false ? { email: user.email, locale: await accountLocale(id) } : null);
  }
  const readers = new Map<string, { account: boolean; email: string; locale: Locale; has: Set<Holding> }>();
  for (const s of stakes) {
    const account = s.userId !== null ? (accounts.get(s.userId) ?? null) : null;
    if (s.userId !== null && account === null) continue;
    const email = (account?.email ?? s.email ?? "").trim();
    if (!email) continue;
    const key = email.toLowerCase();
    const reader = readers.get(key) ?? { account: false, email, locale: "en" as Locale, has: new Set<Holding>() };
    if (account) Object.assign(reader, { account: true, email, locale: account.locale });
    else if (!reader.account && isLocale(s.locale)) reader.locale = s.locale;
    reader.has.add(s.kind);
    readers.set(key, reader);
  }
  const lines: Record<Holding, Phrase> = {
    standing: "vc.mail.standing",
    after: "vc.mail.after",
    pass: "vc.mail.pass",
    membership: "vc.mail.membership",
    credit: credit === "owed" ? "vc.mail.creditOwed" : "vc.mail.creditStays",
  };
  let people = 0;
  for (const [key, reader] of readers) {
    const t = translator(reader.locale, siteName());
    const vars = { venue: v.name, date, phone: v.phone };
    const link = linkIn(`${baseUrl()}${reader.account ? "/account" : "/my-booking"}`, reader.locale);
    const what = (["standing", "after", "pass", "membership", "credit"] as const).filter((k) => reader.has.has(k)).map((k) => t(lines[k], vars));
    const text = [t("vc.mail.intro", vars), ...what, t("vc.mail.ask", { ...vars, link }), siteName()].join("\n\n");
    await enqueue({
      venueId,
      kind: "venue_closing_notice",
      channel: "email",
      recipient: reader.email,
      locale: reader.locale,
      subject: "msg.programmeSubject",
      body: "msg.programmeBody",
      vars: { subject: t("vc.mail.subject", vars), text },
      dedupeKey: `venue-closing:${venueId}:${v.closing_since}:${key}`,
      expiresMinutes: 30 * 24 * 60,
    });
    people++;
  }
  await db.prepare("UPDATE venues SET closing_told_at = datetime('now') WHERE id = ?").run(venueId);
  return people;
}

// ------------------------------------------------------------ the lines

async function one(sql: string, ...params: unknown[]): Promise<{ n: number; amount: number }> {
  const row = (await getDb().prepare(sql).get(...params)) as { n: number | string | null; amount: number | string | null };
  return { n: Number(row.n ?? 0), amount: roundMoney(Number(row.amount ?? 0)) };
}

/** Passes at the venue still running past the closing date with entries left: what voiding each with a refund would give back. */
async function passesLeft(venueId: number, date: string): Promise<{ id: number; back: number }[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.id FROM passes p WHERE p.venue_id = ? AND p.status = 'active' AND p.expires_on > ?
          AND p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0) > 0 ORDER BY p.id`
    )
    .all(venueId, date)) as { id: number }[];
  const { getPassById } = await import("./store");
  const out: { id: number; back: number }[] = [];
  for (const r of rows) {
    const pass = await getPassById(r.id);
    if (!pass) continue;
    // The price paid for each entry, times the entries left: what `voidPass` gives back with a refund.
    const back = pass.entries > 0 ? roundMoney((pass.price * Math.max(0, Math.min(pass.remaining, pass.entries))) / pass.entries) : 0;
    out.push({ id: r.id, back });
  }
  return out;
}

/** Memberships at the venue running past the closing date: what their unused whole months from that date come to. */
async function membershipsLeft(venueId: number, date: string): Promise<{ id: number; back: number }[]> {
  const rows = (await getDb()
    .prepare("SELECT id FROM memberships WHERE venue_id = ? AND status = 'active' AND expires_on > ? ORDER BY id")
    .all(venueId, date)) as { id: number }[];
  const { membershipRefundQuote } = await import("./membership-refunds");
  const out: { id: number; back: number }[] = [];
  for (const r of rows) out.push({ id: r.id, back: (await membershipRefundQuote(r.id, date))?.amounts.unused ?? 0 });
  return out;
}

/** Customers holding stored credit this venue owes (its pot's balance, customer by customer). */
export async function creditHolders(venueId: number): Promise<CreditHolder[]> {
  if ((await creditStanding(venueId)) !== "owed") return [];
  const rows = (await getDb()
    .prepare(
      `SELECT w.user_id AS "userId", u.name, u.email, SUM(w.amount)::float AS balance
         FROM wallet_entries w JOIN users u ON u.id = w.user_id
        WHERE ${inSameBusiness("w.venue_id")} GROUP BY w.user_id, u.name, u.email HAVING SUM(w.amount) > 0 ORDER BY u.name`
    )
    .all(venueId)) as CreditHolder[];
  return rows.map((r) => ({ ...r, balance: roundMoney(Number(r.balance)) }));
}

/** Every liability of a closing venue by type, with counts and amounts, read from where each is kept. */
export async function closeDownLines(venueId: number): Promise<CloseDownLine[]> {
  const state = await closeDownState(venueId);
  if (!state) return [];
  const date = state.closedAt ?? state.today;
  const settled = new Map(
    (
      (await getDb().prepare("SELECT line, reason, by_name, at FROM venue_close_settled WHERE venue_id = ?").all(venueId)) as {
        line: CloseLine;
        reason: string;
        by_name: string;
        at: string;
      }[]
    ).map((r) => [r.line, { reason: r.reason, by: r.by_name, at: r.at }])
  );
  const bookings = await one(
    `SELECT COUNT(*)::int AS n,
            COALESCE(SUM(CASE WHEN b.payment_status = 'paid' THEN b.total_price ELSE b.shares_paid END), 0)::float AS amount
       FROM bookings b JOIN courts c ON c.id = b.court_id
      WHERE c.venue_id = ? AND b.status = 'confirmed' AND b.date > ? AND NOT b.test AND b.demo = 0`,
    venueId,
    date
  );
  const credit = await creditStanding(venueId);
  const holders = credit === "owed" ? await creditHolders(venueId) : [];
  const creditLine =
    credit === "owed"
      ? { n: holders.length, amount: roundMoney(holders.reduce((s, h) => s + h.balance, 0)) }
      : credit === "elsewhere"
        ? await one(
            `SELECT COUNT(*)::int AS n, COALESCE(SUM(balance), 0)::float AS amount FROM (
               SELECT SUM(amount) AS balance FROM wallet_entries w WHERE ${inSameBusiness("w.venue_id")} GROUP BY user_id HAVING SUM(amount) > 0) s`,
            venueId
          )
        : { n: 0, amount: 0 };
  const passes = await passesLeft(venueId, date);
  const memberships = await membershipsLeft(venueId, date);
  const tournaments = await one(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(COALESCE(e.fee, t.entry_fee)), 0)::float AS amount
       FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
      WHERE t.venue_id = ? AND t.status NOT IN ('finished', 'cancelled') AND t.ends_on > ? AND e.status <> 'withdrawn' AND e.paid_at IS NOT NULL`,
    venueId,
    date
  );
  const leagues = await one(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(l.fee), 0)::float AS amount
       FROM league_places p JOIN league_seasons s ON s.id = p.season_id JOIN leagues l ON l.id = s.league_id
      WHERE l.venue_id = ? AND s.status <> 'finished' AND s.ends_on > ? AND p.paid_at IS NOT NULL AND p.withdrawn_at IS NULL`,
    venueId,
    date
  );
  const online = await one(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(p.refund_due - p.refunded), 0)::float AS amount FROM online_payments p
      WHERE p.venue_id = ? AND p.purpose NOT IN ('invoice', 'pack') AND p.refund_due > p.refunded`,
    venueId
  );
  const counter = await one(
    "SELECT COUNT(*)::int AS n, COALESCE(SUM(amount), 0)::float AS amount FROM counter_refunds_owed WHERE venue_id = ? AND settled_at IS NULL",
    venueId
  );
  const fees = await one(
    "SELECT COUNT(*)::int AS n, COALESCE(SUM(amount), 0)::float AS amount FROM counter_fee_refunds_owed WHERE venue_id = ? AND settled_at IS NULL",
    venueId
  );
  const invoices = await one(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(amount), 0)::float AS amount FROM (
       SELECT amount FROM venue_invoices WHERE venue_id = ? AND status = 'due'
       UNION ALL
       SELECT l.amount FROM invoice_lines l JOIN venue_invoices i ON i.id = l.invoice_id WHERE l.venue_id = ? AND i.status = 'due') x`,
    venueId,
    venueId
  );
  const sum = (xs: { back: number }[]) => roundMoney(xs.reduce((s, x) => s + x.back, 0));
  const raw: [CloseLine, number, number][] = [
    ["bookings", bookings.n, bookings.amount],
    ["credit", creditLine.n, creditLine.amount],
    ["passes", passes.length, sum(passes)],
    ["memberships", memberships.length, sum(memberships)],
    ["entries", tournaments.n + leagues.n, roundMoney(tournaments.amount + leagues.amount)],
    ["refunds", online.n + counter.n + fees.n, roundMoney(online.amount + counter.amount + fees.amount)],
    ["invoices", invoices.n, invoices.amount],
  ];
  return raw.map(([line, count, amount]) => {
    const marked = settled.get(line) ?? null;
    const notOwed = line === "credit" && credit !== "owed";
    return {
      line,
      count,
      amount,
      ...(line === "credit" ? { credit } : {}),
      settled: marked,
      done: count === 0 || marked !== null || notOwed,
    };
  });
}

export async function closeDownView(venueId: number, opts: { withHolders: boolean }): Promise<CloseDownView | null> {
  const state = await closeDownState(venueId);
  if (!state) return null;
  const lines = state.closedAt ? await closeDownLines(venueId) : [];
  return {
    state,
    lines,
    holders: state.closedAt && opts.withHolders ? await creditHolders(venueId) : [],
    mayClose: state.closedAt !== null && state.closedMarkedAt === null && state.afterClosingDate && lines.every((l) => l.done),
  };
}

// ------------------------------------------------------------ settling

async function closing(venueId: number): Promise<Result<{ state: CloseDownState; date: string }>> {
  const state = await closeDownState(venueId);
  if (!state) return { ok: false, error: "Venue not found.", status: 404 };
  if (!state.closedAt) return { ok: false, error: "This venue is not closing.", code: "VC_NOT_CLOSING", status: 409 };
  if (state.closedMarkedAt) return { ok: false, error: "This venue is closed already.", status: 409 };
  return { ok: true, state, date: state.closedAt };
}

/** Something of this close-down was settled: from now it cannot be called off. */
async function stampSettled(venueId: number): Promise<void> {
  await getDb().prepare("UPDATE venues SET closing_settled_at = COALESCE(closing_settled_at, datetime('now')) WHERE id = ?").run(venueId);
}

function afterDate(state: CloseDownState): Result<object> {
  return state.afterClosingDate
    ? { ok: true }
    : { ok: false, error: `This is settled from the day after the closing date, ${state.closedAt}: until then it can still be used.`, code: "VC_NOT_YET", status: 409 };
}

export interface Settled {
  /** How many were settled. */
  settled: number;
  /** What could not be, and why (a booking with kit still out, a gateway that refused). */
  left: { ref: string; why: string }[];
}

/**
 * Bookings and classes after the closing date, cancelled by the venue as a closed day cancels them (`venueCancel` with the cause
 * `closure`, nothing offered: the venue is gone), each refunded in full the way it was paid (`refundCancelled`, byVenue) and its
 * customer told as a venue's cancellation tells them. Each is in the activity log.
 */
export async function settleBookings(venueId: number, admin: Staff): Promise<Result<Settled>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const db = getDb();
  const { venueCancel } = await import("./counter-refunds");
  const { owingCustomer } = await import("./notices-owed");
  const { cancelClassAndTell, notifyVenueCancelled, tickOutbox } = await import("./notify");
  const { refundCancelled } = await import("./payments");
  const { logAction, logCancelledBookings, logClassCancelled } = await import("./activity");
  const why = `the venue is closing for good on ${open.date}`;
  const reason = { phrase: "vc.why" as Phrase };
  const classes = (await db
    .prepare(
      `SELECT cl.id FROM classes cl JOIN courts c ON c.id = cl.court_id
        WHERE c.venue_id = ? AND cl.date > ? AND cl.status = 'scheduled' ORDER BY cl.date, cl.start_min`
    )
    .all(venueId, open.date)) as { id: number }[];
  let settled = 0;
  const left: Settled["left"] = [];
  for (const cl of classes) {
    const done = await cancelClassAndTell(cl.id, reason, "closure");
    if (!done.ok) {
      left.push({ ref: `class ${cl.id}`, why: done.error ?? "not cancelled" });
      continue;
    }
    settled += done.cancelled?.length ?? 0;
    if (done.session) await logClassCancelled(admin, done.session, done.cancelled ?? [], why);
  }
  const bookings = (await db
    .prepare(
      `SELECT b.code FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id = ? AND b.date > ? AND b.status = 'confirmed' ORDER BY b.date, b.start_min`
    )
    .all(venueId, open.date)) as { code: string }[];
  const offed: Booking[] = [];
  for (const b of bookings) {
    const done = await owingCustomer("booking_cancelled_by_venue", () => venueCancel(b.code, "closure", { offer: false }));
    if (!done.ok) {
      if (!("code" in done && done.code === "ALREADY_CANCELLED")) left.push({ ref: b.code, why: done.error });
      continue;
    }
    offed.push(done.booking);
    settled++;
    await refundCancelled([done.booking.id], { byVenue: true });
    await notifyVenueCancelled(done.booking, undefined, reason);
  }
  if (settled > 0) {
    await stampSettled(venueId);
    await tickOutbox();
  }
  await logCancelledBookings(admin, venueId, offed, why);
  await logAction(admin, {
    venueId,
    action: "venue.closedown_settled",
    detail: `Bookings after ${open.date}: ${settled} cancelled and refunded in full${left.length > 0 ? `; still standing: ${left.map((l) => l.ref).join(", ")}` : ""}`,
  });
  return { ok: true, settled, left };
}

/**
 * Memberships running past the closing date, stopped there: voided with their unused whole months counted from the closing date
 * (`voidMembership` with `giveBack: "unused"`, as a manager's cancellation gives back), owed back as that path owes it (at the counter,
 * or on its online payment), renewals stopped, the holder told. From the day after the closing date, so nobody loses a day they paid for.
 */
export async function settleMemberships(venueId: number, admin: Staff): Promise<Result<Settled>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const after = afterDate(open.state);
  if (!after.ok) return after;
  const { voidMembership } = await import("./store");
  const { oweBackMembership, stopRenewalOf } = await import("./payments");
  const { tellMembershipCancelled } = await import("./membership-refunds");
  const { asStaff } = await import("./acting-staff");
  const { logAction } = await import("./activity");
  let settled = 0;
  const left: Settled["left"] = [];
  for (const m of await membershipsLeft(venueId, open.date)) {
    const { result, owed } = await asStaff(admin, () =>
      withTransaction(async () => {
        const voided = await voidMembership(m.id, { giveBack: "unused", asOf: open.date });
        const owed = voided.ok && voided.refunded ? await oweBackMembership(m.id, voided.refunded) : null;
        return { result: voided, owed };
      })
    );
    if (!result.ok) {
      left.push({ ref: `membership ${m.id}`, why: result.error });
      continue;
    }
    settled++;
    await stampSettled(venueId);
    const renewal = await stopRenewalOf(m.id);
    if (renewal) left.push({ ref: `membership ${m.id}`, why: `It still renews at the gateway: ${renewal}` });
    await tellMembershipCancelled(m.id, {
      giveBack: "unused",
      amount: result.refunded ?? 0,
      months: result.months ?? 0,
      unusedMonths: result.unusedMonths ?? 0,
      way: owed !== null ? "online" : "counter",
    });
    await logAction(admin, {
      venueId,
      action: "membership.voided",
      detail: `Membership ${m.id}, stopped at the closing date ${open.date}${result.refunded ? `, ${money(result.refunded)} given back for ${result.unusedMonths} of ${result.months} months unused` : ""}${owed !== null ? `, ${money(owed)} paid online owed back` : ""}`,
    });
  }
  await logAction(admin, { venueId, action: "venue.closedown_settled", detail: `Memberships past ${open.date}: ${settled} stopped with their unused months given back` });
  return { ok: true, settled, left };
}

/**
 * Passes with entries left, voided with those entries refunded at the price paid for each (`voidPass` with a refund, `oweBackPass` for
 * what was paid online), as a manager's cancellation with a refund does. From the day after the closing date.
 */
export async function settlePasses(venueId: number, admin: Staff): Promise<Result<Settled>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const after = afterDate(open.state);
  if (!after.ok) return after;
  const { voidPass } = await import("./store");
  const { oweBackPass } = await import("./payments");
  const { asStaff } = await import("./acting-staff");
  const { logAction } = await import("./activity");
  let settled = 0;
  const left: Settled["left"] = [];
  for (const p of await passesLeft(venueId, open.date)) {
    const { result, owed } = await asStaff(admin, () =>
      withTransaction(async () => {
        const voided = await voidPass(p.id, { refund: true });
        return { result: voided, owed: voided.ok && voided.refunded ? await oweBackPass(p.id, voided.refunded) : null };
      })
    );
    if (!result.ok) {
      left.push({ ref: `pass ${p.id}`, why: result.error });
      continue;
    }
    settled++;
    await stampSettled(venueId);
    await logAction(admin, {
      venueId,
      action: "pass.voided",
      detail: `Pass ${p.id}, the venue closing on ${open.date}${result.refunded !== undefined ? `, ${money(result.refunded)} unused handed back` : ""}${owed !== null ? `, ${money(owed)} paid online owed back` : ""}`,
    });
  }
  await logAction(admin, { venueId, action: "venue.closedown_settled", detail: `Passes past ${open.date}: ${settled} cancelled with their unused entries given back` });
  return { ok: true, settled, left };
}

/**
 * Refunds owed online at the venue, sent through its gateway while its account is still connected and the gateway can refund
 * (`refundOnline`); the rest stay under *Refunds owed*, to be refunded in the gateway and marked refunded by hand there, with a note.
 * Counter money owed back is handed back at the counter as it always is.
 */
export async function settleRefunds(venueId: number, admin: Staff): Promise<Result<Settled>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const { refundOnline } = await import("./payments");
  const { logAction } = await import("./activity");
  const owed = (await getDb()
    .prepare(
      `SELECT id FROM online_payments WHERE venue_id = ? AND purpose NOT IN ('invoice', 'pack') AND refund_due > refunded AND status = 'paid' ORDER BY id`
    )
    .all(venueId)) as { id: number }[];
  let settled = 0;
  const left: Settled["left"] = [];
  for (const p of owed) {
    const done = await refundOnline(p.id, venueId, admin.id).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : "refused" }));
    if (done.ok) {
      settled++;
      await stampSettled(venueId);
    } else left.push({ ref: `payment ${p.id}`, why: done.error });
  }
  await logAction(admin, {
    venueId,
    action: "venue.closedown_settled",
    detail: `Refunds owed online: ${settled} refunded through the gateway${left.length > 0 ? `; ${left.length} left for Refunds owed` : ""}`,
  });
  return { ok: true, settled, left };
}

/**
 * Stored credit the venue owes, refunded to a customer in money outside the app (a transfer, cash at the counter: the venue's or the
 * owner's, never the platform's own money) and recorded here with a note, as a refund made by hand is: a ledger line takes the
 * customer's balance in this pot to nothing. From the day after the closing date, while the credit could still be spent.
 */
export async function recordCreditRefunded(venueId: number, userId: number, note: string, admin: Staff): Promise<Result<{ amount: number }>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const after = afterDate(open.state);
  if (!after.ok) return after;
  if ((await creditStanding(venueId)) !== "owed")
    return { ok: false, error: "This venue does not owe its customers' credit: it can still be spent elsewhere.", status: 409 };
  const written = note.trim().slice(0, 200);
  if (written.length < 3) return { ok: false, error: "Say how it was refunded, so it can be found again.", status: 400 };
  const db = getDb();
  const amount = await withTransaction(async () => {
    const row = (await db
      .prepare(`SELECT COALESCE(SUM(amount), 0)::float AS balance FROM wallet_entries w WHERE w.user_id = ? AND ${inSameBusiness("w.venue_id")}`)
      .get(userId, venueId)) as { balance: number };
    const balance = roundMoney(Number(row.balance));
    if (balance <= 0) return 0;
    await db
      .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, admin_id, venue_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run(userId, -balance, ...withPhrase(said("srv.wallet.closedRefunded")), admin.id, venueId);
    return balance;
  });
  if (amount <= 0) return { ok: false, error: "That customer holds no credit here.", status: 409 };
  await stampSettled(venueId);
  const { logAction } = await import("./activity");
  await logAction(admin, {
    venueId,
    action: "venue.credit_refunded",
    detail: `${money(amount)} of stored credit refunded by hand to customer ${userId}: ${written}`,
  });
  return { ok: true, amount };
}

/** A line the platform owner says is settled, with why (settled outside the app, or nothing to be done). Logged. */
export async function markLineSettled(venueId: number, line: CloseLine, reason: string, admin: Staff): Promise<Result<object>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const why = reason.trim().slice(0, 300);
  if (why.length < 5) return { ok: false, error: "Say why this is settled.", status: 400 };
  await getDb()
    .prepare(
      `INSERT INTO venue_close_settled (venue_id, line, reason, by_name) VALUES (?, ?, ?, ?)
       ON CONFLICT (venue_id, line) DO UPDATE SET reason = EXCLUDED.reason, by_name = EXCLUDED.by_name, at = datetime('now')`
    )
    .run(venueId, line, why, admin.name);
  await stampSettled(venueId);
  const { logAction } = await import("./activity");
  await logAction(admin, { venueId, action: "venue.closedown_marked", detail: `${line}: ${why}` });
  return { ok: true };
}

/**
 * After the closing date, with every line settled or marked settled: the venue is closed. Customers see that it has closed and
 * cannot book it; its records stay; credit, passes and memberships there no longer keep an account from being erased.
 */
export async function markClosed(venueId: number, admin: Staff): Promise<Result<{ state: CloseDownState }>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const after = afterDate(open.state);
  if (!after.ok) return after;
  const waiting = (await closeDownLines(venueId)).filter((l) => !l.done);
  if (waiting.length > 0)
    return {
      ok: false,
      error: `Still to settle: ${waiting.map((l) => l.line).join(", ")}. Settle each, or mark it settled with a reason.`,
      code: "VC_NOT_SETTLED",
      status: 409,
    };
  await getDb()
    .prepare("UPDATE venues SET closed_marked_at = datetime('now'), closed_marked_by = ? WHERE id = ? AND closed_marked_at IS NULL")
    .run(admin.name, venueId);
  const { logAction } = await import("./activity");
  await logAction(admin, { venueId, action: "venue.closed", detail: `Closed for good after ${open.date}; every liability settled or marked settled` });
  const { tellVenueStaffEach } = await import("./owner-alerts");
  await tellVenueStaffEach(venueId, (t) => ({
    subject: t("vc.alert.closed.s", { venue: open.state.venueName }),
    body: t("vc.alert.closed.b", { venue: open.state.venueName }),
  }));
  return { ok: true, state: (await closeDownState(venueId))! };
}

// ------------------------------------------------------------ calling it off

export interface StoppedRenewal {
  membershipId: number;
  code: string;
  holderName: string;
}

/**
 * The platform owner calls off a close-down started by mistake, with a reason: only on or before the closing date, and only while
 * nothing of it has been settled or marked settled (what was cancelled, voided or refunded cannot be put back: `VC_CALL_OFF_SETTLED`;
 * after the date, `VC_CALL_OFF_PASSED`). The closing state is cleared, so the venue sells again and is back in every list. Renewals the
 * start stopped at the gateway are not started again (a cancelled Stripe subscription cannot be revived): they are answered, for the
 * owner to ask those members to renew. Each customer who was sent the closing notice is told once that the venue is staying open, and
 * its staff are told. Logged by the route.
 */
export async function callOffCloseDown(
  venueId: number,
  reason: string
): Promise<Result<{ state: CloseDownState; told: number; renewalsNotRestarted: StoppedRenewal[] }>> {
  const open = await closing(venueId);
  if (!open.ok) return open;
  const ENGLISH = translator("en");
  const { errorText } = await import("./i18n");
  if (!open.state.mayCallOff) {
    const code = open.state.afterClosingDate ? "VC_CALL_OFF_PASSED" : "VC_CALL_OFF_SETTLED";
    const vars = { date: open.date };
    return { ok: false, error: errorText(ENGLISH, code, vars), code, vars, status: 409 };
  }
  const why = reason.trim().slice(0, 500);
  if (why.length < 3) return { ok: false, error: "Say why: their staff are told.", status: 400 };
  const v = (await venueRow(venueId))!;
  const db = getDb();
  const renewalsNotRestarted = (await db
    .prepare(
      `SELECT m.id AS "membershipId", m.code, m.holder_name AS "holderName" FROM membership_subscriptions s JOIN memberships m ON m.id = s.membership_id
        WHERE s.venue_id = ? AND s.status = 'stopped' AND s.stopped_at >= substr(?, 1, 19) ORDER BY m.id`
    )
    .all(venueId, v.closing_since)) as StoppedRenewal[];
  const cleared = await db
    .prepare(
      `UPDATE venues SET closed_at = NULL, closing_since = NULL, closing_by = NULL, closing_reason = NULL, closing_told_at = NULL,
              closing_settled_at = NULL, close_requested_at = NULL, close_requested_by = NULL, close_request_note = NULL
        WHERE id = ? AND closed_at IS NOT NULL AND closing_settled_at IS NULL AND closed_marked_at IS NULL RETURNING id`
    )
    .get(venueId);
  if (!cleared) return { ok: false, error: "This venue is not closing.", code: "VC_NOT_CLOSING", status: 409 };

  // Everybody the closing notice went to, once, in the language it was written in.
  const told = (await db
    .prepare("SELECT DISTINCT ON (lower(recipient)) recipient, locale FROM messages WHERE kind = 'venue_closing_notice' AND dedupe_key LIKE ? ORDER BY lower(recipient), id")
    .all(`venue-closing:${venueId}:${v.closing_since}:%`)) as { recipient: string; locale: string | null }[];
  for (const r of told) {
    const locale: Locale = isLocale(r.locale) ? r.locale : "en";
    const t = translator(locale, siteName());
    const vars = { venue: v.name, date: v.closed_at ?? "", phone: v.phone };
    await enqueue({
      venueId,
      kind: "venue_staying_open_notice",
      channel: "email",
      recipient: r.recipient,
      locale,
      subject: "msg.programmeSubject",
      body: "msg.programmeBody",
      vars: { subject: t("vc.stay.subject", vars), text: `${t("vc.stay.body", vars)}\n\n${siteName()}` },
      dedupeKey: `venue-staying:${venueId}:${v.closing_since}:${r.recipient.toLowerCase()}`,
      expiresMinutes: 30 * 24 * 60,
    });
  }
  const { tellVenueStaffEach } = await import("./owner-alerts");
  await tellVenueStaffEach(venueId, (t) => ({
    subject: t("vc.alert.calledOff.s", { venue: v.name }),
    body: t("vc.alert.calledOff.b", { venue: v.name, why, n: renewalsNotRestarted.length }),
  }));
  return { ok: true, state: (await closeDownState(venueId))!, told: told.length, renewalsNotRestarted };
}

/** A manager takes back their request to close the venue, while the owner has not started a close-down. */
export async function withdrawCloseRequest(venueId: number): Promise<Result<object>> {
  const v = await venueRow(venueId);
  if (!v) return { ok: false, error: "Venue not found.", status: 404 };
  if (v.closed_at) return { ok: false, error: "This venue is already closing.", code: "VC_ALREADY", status: 409 };
  const done = await getDb()
    .prepare("UPDATE venues SET close_requested_at = NULL, close_requested_by = NULL, close_request_note = NULL WHERE id = ? AND close_requested_at IS NOT NULL RETURNING id")
    .get(venueId);
  return done ? { ok: true } : { ok: false, error: "There is no request to take back.", status: 409 };
}
