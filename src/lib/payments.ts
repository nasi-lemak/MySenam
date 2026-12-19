import { randomUUID } from "node:crypto";
import { isOpen, venueIsOpen } from "./listing";
import { closingRefusalFor } from "./venue-closing";
import { hoursOf } from "./interval";
import { creditScope, isMarketplace } from "./mode";
import { getDb, isUniqueViolation, withTransaction } from "./db";
import {
  gatewayFor,
  offeredGateways,
  openCheckout,
  platformAccount,
  type CredentialField,
  type GatewayAccount,
  type PaymentGateway,
  type PaymentResult,
  type ProviderId,
} from "./gateways";
import type { DisputeEvent, RefundsEvent, SubscriptionEvent } from "./gateways/types";
import { staffSentences, tellOwnersEach, tellVenueStaffEach } from "./owner-alerts";
import type { StaffT } from "./staff-i18n";
import { seal, unseal } from "./secrets";
import { findBooking, getCourt, getPassById, getVenue, membershipById } from "./store";
import { attachPayment, HOLD_MINUTES, holdPurchase, membershipForPayment, purchaseTerms, releaseForPayment, releasePurchase } from "./membership-purchases";
import { accessSettings, accountPhone } from "./access";
import { mayBuyAt, passForPayment, passPurchaseTerms, type PassPurchaseRequest } from "./pass-purchases";
import { toWhatsAppNumber } from "./transports";
import { baseUrl } from "./outbox";
import { addDays, formatHour, localDateOf, todayISO } from "./time";
import { venueZoneOf, zoneSettings } from "./zones";
import { Booking, MAX_TOP_UP } from "./types";
import { settleInvoice } from "./billing";
import { settlePack } from "./whatsapp-credit";
import { notifyBookingConfirmed, notifyPaid } from "./notify";
import { extendHolds, holdPolicy, PAYMENT_PAGE_MINUTES, recruitmentPaymentWindow, releaseExpiredHolds } from "./holds";
import { venueBaseUrl } from "./storefront";
import { errorText, isLocale, translator, type ErrorCode } from "./i18n";
import { disputeReviewToken, recordConvertedDispute, recruitmentCollectionBlocked, recruitmentRefundBlocked } from "./recruitment-disputes";
import { money, region, isAmount, roundMoney } from "./region";
import { creditReceipt, documentFor, entrySale, issueReceipt, keepBookingReceipt, paidVia, placeSale, saidLine, type Line } from "./documents";
import { venueTax } from "./tax";
import { clockValue, said, withPhrase, type StaffText } from "./staff-text";
import { cancelPolicy, struckOut, type OnlineRefunds } from "./cancel-policy";
import { activateVoucher, pendingVoucher, sendVoucher, type Voucher, type VoucherInput } from "./vouchers";
import { alertPaymentToCheck, assessSettlement, clearResolvedPaymentEvidenceAlert, fromMinor, ISSUE_ENGLISH, logSettlement, recordReceived, toMinor, type Assessment, type SettlementIssue } from "./payment-settlement";

/**
 * Paying for a booking online, into the venue's own account.
 *
 * The gateway account belongs to the venue, not to the platform: a customer's
 * money goes straight to the business they booked with. Nothing here holds
 * money, owes it, or pays it out — which is the line between running booking
 * software and running a payments business.
 *
 * A booking does not wait on its payment. It stands the moment it is made, as
 * it always has, and paying online is one more way to settle it, beside the
 * counter, credit and passes. An abandoned payment page leaves a booking
 * unpaid, exactly as walking away from the counter would.
 */

// ------------------------------------------------------------ the account

interface AccountRow {
  venue_id: number;
  provider: string;
  /** JSON: each field the gateway asks for, its secrets sealed one by one. */
  credentials: string;
  sandbox: number;
  enabled: number;
  updated_at: string;
}

/** A gateway a venue can connect, as the settings form shows it. */
export interface GatewayChoice {
  id: ProviderId;
  name: string;
  methods: string;
  fields: CredentialField[];
  setup?: string;
  setupPhrase?: StaffText;
  /** Where the gateway should send its reports, when the venue sets that up itself. */
  callbackUrl?: string;
  /** Test or live follows the key, so there is no sandbox switch to set. */
  sandboxFromKey: boolean;
}

/** What staff see of a venue's gateway account. The keys never leave. */
export interface PaymentSettings {
  provider: ProviderId;
  providerName: string;
  /** The gateways this install offers, to connect or switch to. */
  choices: GatewayChoice[];
  configured: boolean;
  enabled: boolean;
  sandbox: boolean;
  /**
   * Each field as it may be shown: a plain one in full, a secret by its last
   * four characters (to tell which key is in), null when not set.
   */
  details: Record<string, string | null>;
  /**
   * The keys are stored but cannot be read: this install was restored onto
   * another machine, or its secret changed. They need entering again.
   */
  unreadable: boolean;
  updatedAt: string | null;
}

async function accountRow(venueId: number): Promise<AccountRow | undefined> {
  return await getDb().prepare("SELECT * FROM venue_payment_accounts WHERE venue_id = ?").get(venueId) as
    | AccountRow
    | undefined;
}

function storedFields(row: AccountRow): Record<string, string> {
  try {
    const parsed = JSON.parse(row.credentials) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

/** The row's credentials in the clear, or null if any is missing or cannot be unsealed here. */
function readAccount(row: AccountRow): GatewayAccount | null {
  const gateway = gatewayFor(row.provider);
  if (!gateway) return null;
  const stored = storedFields(row);
  const credentials: Record<string, string> = {};
  for (const f of gateway.fields) {
    const value = stored[f.key] === undefined ? null : f.secret ? unseal(stored[f.key]) : stored[f.key];
    if (!value) return null;
    credentials[f.key] = value;
  }
  return { provider: gateway.id, sandbox: row.sandbox === 1, credentials };
}

/**
 * How long an account a venue replaced or removed is kept, so pages opened with it are still checked with its keys
 * (M32): pages are offered for at most a day (`startBookingPayment`), and a gateway retries a callback for some days.
 */
export const RETIRED_ACCOUNT_DAYS = 7;

/**
 * The venue's account as it stands, kept as retired before it is replaced or removed, unless the venue says its keys
 * may have leaked (`revoke`): then none is kept, and every retired one is forgotten too. Nothing is kept when the
 * account is unchanged (the same gateway, keys and mode).
 */
async function retireAccount(existing: AccountRow | undefined, revoke: boolean, next?: GatewayAccount): Promise<void> {
  if (!existing) return;
  const db = getDb();
  if (revoke) {
    await db.prepare("DELETE FROM retired_payment_accounts WHERE venue_id = ?").run(existing.venue_id);
    return;
  }
  const was = readAccount(existing);
  if (!was) return;
  if (next && next.provider === was.provider && next.sandbox === was.sandbox && JSON.stringify(next.credentials) === JSON.stringify(was.credentials)) return;
  await db
    .prepare(
      `INSERT INTO retired_payment_accounts (venue_id, provider, credentials, sandbox, in_force_from, keep_until)
       VALUES (?, ?, ?, ?, ?, datetime('now', '+${RETIRED_ACCOUNT_DAYS} days'))`
    )
    .run(existing.venue_id, existing.provider, existing.credentials, existing.sandbox, existing.updated_at);
}

/** Retired accounts past their seven days: deleted, keys and all (the scheduler's refund round, lib/scheduler.ts). */
export async function forgetRetiredPaymentAccounts(): Promise<number> {
  return (await getDb().prepare("DELETE FROM retired_payment_accounts WHERE keep_until <= datetime('now')").run()).changes;
}

const choice = (g: PaymentGateway): GatewayChoice => ({
  id: g.id,
  name: g.name,
  methods: g.methods,
  fields: g.fields,
  ...(g.setup ? { setup: g.setup } : {}),
  ...(g.setupPhrase ? { setupPhrase: g.setupPhrase } : {}),
  ...(g.webhook ? { callbackUrl: `${baseUrl()}/api/payments/${g.id}/callback` } : {}),
  sandboxFromKey: Boolean(g.sandboxFrom),
});

export async function paymentSettings(venueId: number): Promise<PaymentSettings> {
  const row = await accountRow(venueId);
  const choices = offeredGateways().map(choice);
  const gateway = (row && gatewayFor(row.provider)) || offeredGateways()[0];
  if (!row)
    return {
      provider: gateway.id,
      providerName: gateway.name,
      choices,
      configured: false,
      enabled: false,
      sandbox: false,
      details: Object.fromEntries(gateway.fields.map((f) => [f.key, null])),
      unreadable: false,
      updatedAt: null,
    };
  const stored = storedFields(row);
  const details: Record<string, string | null> = {};
  let unreadable = false;
  for (const f of gateway.fields) {
    if (stored[f.key] === undefined) {
      details[f.key] = null;
      continue;
    }
    if (!f.secret) {
      details[f.key] = stored[f.key];
      continue;
    }
    const value = unseal(stored[f.key]);
    if (value === null) unreadable = true;
    details[f.key] = value ? value.slice(-4) : null;
  }
  return {
    provider: gateway.id,
    providerName: gateway.name,
    // A venue on a gateway this install no longer offers still sees it.
    choices: choices.some((c) => c.id === gateway.id) ? choices : [...choices, choice(gateway)],
    configured: true,
    enabled: row.enabled === 1,
    sandbox: row.sandbox === 1,
    details,
    unreadable,
    updatedAt: row.updated_at,
  };
}

/** The account to take payment through, or null when the venue takes no payment online. */
export async function venueAccount(venueId: number): Promise<GatewayAccount | null> {
  const row = await accountRow(venueId);
  if (!row || row.enabled !== 1) return null;
  return readAccount(row);
}

export async function takesPaymentOnline(venueId: number): Promise<boolean> {
  return (await venueAccount(venueId)) !== null && (await venueIsOpen(venueId));
}

export type SettingsResult = { ok: true; settings: PaymentSettings } | { ok: false; error: string };

/**
 * Connect a venue's gateway account. A field may be left out to keep the one
 * already stored, so turning it off or switching to sandbox does not mean
 * finding the keys again; switching gateway means entering the new one's.
 * Billplz's three fields may also be given at the top level, as they were
 * before there was a choice of gateway.
 */
export async function savePaymentSettings(
  venueId: number,
  input: {
    provider?: string;
    credentials?: Record<string, unknown>;
    apiKey?: string;
    collectionId?: string;
    xSignatureKey?: string;
    sandbox: boolean;
    enabled: boolean;
    /** Try the credentials against the gateway before saving them (the settings form does). */
    check?: boolean;
    /** The keys being replaced may have leaked: pages opened with them are no longer checked with them (M32). */
    revokeOld?: boolean;
  }
): Promise<SettingsResult> {
  if (!await getVenue(venueId)) return { ok: false, error: "Venue not found." };
  const existing = await accountRow(venueId);
  const gateway = gatewayFor(input.provider ?? existing?.provider ?? offeredGateways()[0].id);
  if (!gateway || (!offeredGateways().includes(gateway) && gateway.id !== existing?.provider))
    return { ok: false, error: "That payment gateway is not offered here." };

  const given: Record<string, unknown> = { ...(input.credentials ?? {}) };
  if (gateway.id === "billplz")
    for (const key of ["apiKey", "collectionId", "xSignatureKey"] as const)
      if (input[key] !== undefined && given[key] === undefined) given[key] = input[key];

  // Kept fields count only when they belong to the same gateway.
  const stored = existing && existing.provider === gateway.id ? storedFields(existing) : {};
  const plain: Record<string, string> = {};
  const sealed: Record<string, string> = {};
  for (const f of gateway.fields) {
    const typed = typeof given[f.key] === "string" ? (given[f.key] as string).trim() : "";
    if (typed !== "") {
      if (typed.length > 200) return { ok: false, error: `${f.label} is too long.` };
      plain[f.key] = typed;
      sealed[f.key] = f.secret ? seal(typed) : typed;
      continue;
    }
    if (stored[f.key] === undefined)
      return { ok: false, error: `${f.label} is needed${existing?.provider === gateway.id ? "" : " the first time"}.` };
    const kept = f.secret ? unseal(stored[f.key]) : stored[f.key];
    if (!kept)
      return { ok: false, error: "The stored keys cannot be read on this install. Enter them again." };
    plain[f.key] = kept;
    sealed[f.key] = stored[f.key];
  }
  const wrong = gateway.checkCredentials(plain);
  if (wrong) return { ok: false, error: wrong };
  const sandbox = gateway.sandboxFrom ? gateway.sandboxFrom(plain) : input.sandbox;
  if (input.check && input.enabled && gateway.testConnection) {
    const refused = await gateway.testConnection({ provider: gateway.id, sandbox, credentials: plain });
    if (refused) return { ok: false, error: refused };
  }

  // The account being replaced is kept a while, for pages already opened with it (M32).
  await retireAccount(existing, input.revokeOld === true, { provider: gateway.id, sandbox, credentials: plain });
  await getDb()
    .prepare(`
      INSERT INTO venue_payment_accounts (venue_id, provider, credentials, sandbox, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(venue_id) DO UPDATE SET
        provider = excluded.provider,
        credentials = excluded.credentials,
        sandbox = excluded.sandbox,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at
    `)
    .run(venueId, gateway.id, JSON.stringify(sealed), sandbox ? 1 : 0, input.enabled ? 1 : 0);
  return { ok: true, settings: await paymentSettings(venueId) };
}

/**
 * The venue takes payments at the counter only. Its account is kept as retired for seven days, so pages already sent
 * are still recorded when paid, unless the venue says its keys may have leaked (`revoke`).
 */
export async function removePaymentSettings(venueId: number, opts: { revoke?: boolean } = {}): Promise<void> {
  await retireAccount(await accountRow(venueId), opts.revoke === true);
  await getDb().prepare("DELETE FROM venue_payment_accounts WHERE venue_id = ?").run(venueId);
}

// ------------------------------------------------------------ paying

interface PaymentRow {
  id: number;
  provider: string;
  bill_id: string;
  url: string;
  venue_id: number | null;
  amount: number;
  status: "pending" | "paid";
  payer_name: string | null;
  payer_phone: string | null;
  created_at: string;
  paid_at: string | null;
  refund_due: number;
  refunded: number;
  /** 1: a page for the venue's deposit only, not the whole price. */
  deposit?: number;
  /** Converted booking payment, even if its booking link is erased. */
  recruitment_checkout?: number;
  recruitment_applied_amount?: number | null;
  /** A provider page returned after its converted checkout opening was fenced out. */
  page_closed_at?: string | null;
  purpose: "booking" | "invoice" | "share" | "entry" | "league" | "pack" | "topup" | "membership" | "voucher" | "split" | "coach" | "pass" | "addon";
  /** A dearer coach's difference (lib/lesson-coaches.ts): the change, and which attempt at paying it this page is. */
  coach_change_id?: number | null;
  coach_attempt?: number | null;
  /** Extras added after booking (lib/addon-purchases.ts, migration 0381): the purchase this page pays. */
  addon_purchase_id?: number | null;
  invoice_id: number | null;
  split_id?: number | null;
  game_player_id: number | null;
  /** Accepted-place generation captured before the checkout was opened (legacy bills have none). */
  game_share_generation?: number | null;
  game_share_consent_id?: number | null;
  tournament_entry_id: number | null;
  league_place_id: number | null;
  pack_id: number | null;
  topup_user_id?: number | null;
  voucher_id?: number | null;
  member_user_id?: number | null;
  membership_plan_id?: number | null;
  membership_id?: number | null;
  auto_renew?: number;
  subscription_id?: string | null;
  /** A pass bought online (migration 0264; lib/pass-purchases.ts): the product, the buyer, whose place, and the pass it issued. */
  pass_product_id?: number | null;
  pass_user_id?: number | null;
  pass_holder_kind?: "customer" | "participant" | null;
  pass_participant_id?: number | null;
  pass_id?: number | null;
  /** What the gateway reported taking and why a payment was not (or not wholly) applied (migration 0316; lib/payment-settlement.ts). */
  received_amount?: number | null;
  billed_amount?: number | null;
  settlement_issue?: SettlementIssue | null;
}

export interface OnlinePayment {
  id: number;
  billId: string;
  url: string;
  venueId: number | null;
  amount: number;
  status: "pending" | "paid";
  payerName: string | null;
  payerPhone: string | null;
  createdAt: string;
  paidAt: string | null;
  /** The gateway it was paid through: "Stripe". */
  providerName: string;
  /** Still to be refunded in the gateway, for bookings cancelled after paying. */
  refundOwed: number;
  refunded: number;
  /** The gateway refunds through its API, with one click; otherwise staff refund in its dashboard. */
  refundsByApi: boolean;
  bookingCodes: string[];
  /** A customer paying for bookings, a player paying their share of somebody's, or a venue its invoice. */
  purpose: "booking" | "invoice" | "share" | "entry" | "league" | "pack" | "topup" | "membership" | "voucher" | "split" | "coach" | "pass" | "addon";
  /** A dearer coach's difference: the coach change it was for. */
  coachChangeId?: number;
  /** Extras added after booking: the purchase it was for (lib/addon-purchases.ts). */
  addonPurchaseId?: number;
  /** The membership a paid membership fee made. */
  membership?: {
    code: string;
    venueId: number;
    venueName: string;
    startsOn: string;
    expiresOn: string;
    /** Whose it is, when it is a participant's own (a child's): their name. Null: the buyer's own. */
    holderName: string | null;
    /** The people a family membership covers besides its holder, by name. */
    covers: string[];
  };
  /** On a refund owed (`refundsOwed`): since when, the date the customer was told, and whether that has passed. */
  owed?: RefundClock;
  /**
   * Why the money was not applied, or needs a look: set where the gateway's figures did not match the page's, or the
   * payment came after the booking's hold was let go (lib/payment-settlement.ts, ADR 0065). `amount` is then what was
   * received, and `billedAmount` what the page asked for.
   */
  settlementIssue?: SettlementIssue;
  billedAmount?: number;
  /** Converted booking checkout, even if the booking link was erased. */
  recruitmentCheckout?: true;
  recruitmentDisputeBlocked?: true;
  /** The pass a payment for one issued (lib/pass-purchases.ts). */
  pass?: { code: string; name: string; venueId: number; venueName: string; expiresOn: string; holderName: string | null };
}

/** How long a refund has been owed, against the days the venue tells customers it takes. */
export interface RefundClock {
  since: string;
  /** The last day of the venue's promise (`refund_within_days`), YYYY-MM-DD, as the venue's calendar has it. */
  dueBy: string;
  days: number;
  overdue: boolean;
}

const DAY_MS = 86_400_000;

/**
 * `since` is a stored UTC `YYYY-MM-DD HH:MM:SS`; null for one not yet noted,
 * which is owed from now. `zone` is the venue's (the install's if not given):
 * the date customers and staff are told is the venue's own, not UTC's, which
 * is a day early for anything noted before 08:00 in Malaysia.
 */
export function refundClock(since: string | null, withinDays: number, now = new Date(), zone?: string): RefundClock {
  const start = since ? new Date(`${since.replace(" ", "T")}Z`) : now;
  const due = new Date(start.getTime() + withinDays * DAY_MS);
  return {
    since: start.toISOString().slice(0, 19).replace("T", " "),
    dueBy: localDateOf(due.toISOString(), zone),
    days: Math.max(0, Math.floor((now.getTime() - start.getTime()) / DAY_MS)),
    overdue: now.getTime() > due.getTime(),
  };
}

async function toPayment(r: PaymentRow): Promise<OnlinePayment> {
  const codes = r.coach_change_id
    ? ((await getDb()
        .prepare("SELECT b.code FROM lesson_coach_changes l JOIN bookings b ON b.id = l.booking_id WHERE l.id = ?")
        .all(r.coach_change_id)) as { code: string }[])
    : r.addon_purchase_id
      ? ((await getDb()
          .prepare("SELECT b.code FROM addon_purchases a JOIN bookings b ON b.id = a.booking_id WHERE a.id = ?")
          .all(r.addon_purchase_id)) as { code: string }[])
    : ((await getDb()
        .prepare(
          "SELECT b.code FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = ? ORDER BY b.date, b.start_min"
        )
        .all(r.id)) as { code: string }[]);
  return {
    id: r.id,
    billId: r.bill_id,
    url: r.url,
    venueId: r.venue_id,
    amount: r.amount,
    status: r.status,
    payerName: r.payer_name,
    payerPhone: r.payer_phone,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    providerName: gatewayFor(r.provider)?.name ?? r.provider,
    refundOwed: Math.max(0, roundMoney(r.refund_due - r.refunded)),
    refunded: r.refunded,
    refundsByApi: typeof gatewayFor(r.provider)?.refund === "function",
    bookingCodes: codes.map((c) => c.code),
    purpose: r.purpose,
    ...(r.membership_id ? { membership: await membershipSummary(r.membership_id) } : {}),
    ...(r.coach_change_id ? { coachChangeId: r.coach_change_id } : {}),
    ...(r.addon_purchase_id ? { addonPurchaseId: r.addon_purchase_id } : {}),
    ...(r.pass_id ? { pass: await passSummary(r.pass_id) } : {}),
    ...(r.settlement_issue ? { settlementIssue: r.settlement_issue } : {}),
    ...(r.recruitment_checkout === 1 ? { recruitmentCheckout: true as const, ...(await recruitmentRefundBlocked(r.id) ? { recruitmentDisputeBlocked: true as const } : {}) } : {}),
    ...(r.billed_amount != null ? { billedAmount: Number(r.billed_amount) } : {}),
  };
}

async function passSummary(id: number): Promise<OnlinePayment["pass"]> {
  const p = await getPassById(id);
  return p
    ? { code: p.code, name: p.name, venueId: p.venueId, venueName: p.venueName, expiresOn: p.expiresOn, holderName: p.holderParticipantName ?? null }
    : undefined;
}

async function membershipSummary(id: number): Promise<OnlinePayment["membership"]> {
  const m = await membershipById(id);
  return m
    ? {
        code: m.code,
        venueId: m.venueId,
        venueName: m.venueName,
        startsOn: m.startsOn,
        expiresOn: m.expiresOn,
        holderName: m.holderParticipantId ? (m.holderParticipantName ?? null) : null,
        covers: (m.covers ?? []).map((c) => c.name),
      }
    : undefined;
}

export async function paymentByBill(billId: string): Promise<OnlinePayment | null> {
  const row = await getDb().prepare("SELECT * FROM online_payments WHERE bill_id = ?").get(billId) as
    | PaymentRow
    | undefined;
  return row ? await toPayment(row) : null;
}

export type StartResult =
  | { ok: true; url: string; amount: number; reused: boolean; /** Only the venue's deposit. */ deposit?: boolean }
  | { ok: false; error: string; status: number; code?: ErrorCode | `MBO_${string}` | `PSO_${string}`; vars?: Record<string, string | number> };

/**
 * Send a customer to pay for one or more of their bookings.
 *
 * Every code must be theirs — the phone number proves it, as it does for
 * looking a booking up — and at the same venue, because the money goes to that
 * venue's account. Sessions already paid, or cancelled, are left out rather
 * than refused, so paying for a series after settling one week at the counter
 * charges for the rest.
 */
export async function startBookingPayment(input: {
  codes: string[];
  phone: string;
  /** Only the venue's deposit now, where it takes one (lib/holds.ts): the rest at the counter. */
  deposit?: boolean;
  /** A storefront may accept payments only for its own venues. */
  venueScope?: readonly number[];
}): Promise<StartResult> {
  const codes = [...new Set(input.codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (codes.length === 0) return { ok: false, error: "Which booking is this for?", status: 400 };

  const bookings: Booking[] = [];
  for (const code of codes) {
    const booking = await findBooking(code, input.phone);
    if (!booking)
      return { ok: false, error: "Booking not found. Check the code and phone number.", status: 404 };
    bookings.push(booking);
  }

  const venueIds = new Set<number | undefined>();
  for (const b of bookings) venueIds.add((await getCourt(b.courtId))?.venueId);
  if (venueIds.size !== 1)
    return { ok: false, error: "Bookings at different venues are paid separately.", status: 400 };
  const venueId = [...venueIds][0];
  if (venueId === undefined || (input.venueScope && !input.venueScope.includes(venueId)))
    return { ok: false, error: "Booking not found. Check the code and phone number.", status: 404 };
  const venue = await getVenue(venueId);
  if (!venue) return { ok: false, error: "Booking not found. Check the code and phone number.", status: 404 };
  // Not to a draft, nor a venue off the marketplace (lib/listing.ts).
  if (!isOpen(venue))
    return { ok: false, error: `${venue.name} is not taking payment online at the moment.`, status: 409 };
  const account = await venueAccount(venueId);
  if (!account)
    return { ok: false, error: `${venue.name} does not take payment online.`, status: 409 };

  // A booking on a company account is paid by its invoice, never online as well.
  if (bookings.some((b) => b.accountId != null && b.status === "confirmed" && b.paymentStatus === "unpaid"))
    return { ok: false, error: "This booking is charged to a company account: it is paid when the account's invoice is.", code: "BOOKING_ON_ACCOUNT", status: 409 };
  const due = bookings.filter((b) => b.status === "confirmed" && b.paymentStatus === "unpaid");
  if (due.length === 0)
    return { ok: false, error: "There is nothing left to pay on this booking.", status: 409 };
  // Less whatever other players in an open game have paid towards it.
  const amount = Math.round(due.reduce((sum, b) => sum + b.totalPrice - b.sharesPaid, 0) * 100) / 100;
  if (amount <= 0)
    return { ok: false, error: "There is nothing left to pay on this booking.", status: 409 };

  // A deposit, where the venue takes one and none is paid on these yet: that share of what is due now,
  // split across the bookings in proportion, the last taking the rounding.
  // Not for a number past its strikes here, which pays in full to book (lib/cancel-policy.ts).
  const depositPercent =
    input.deposit && !(await struckOut(venueId, bookings[0].phone)).out ? (await holdPolicy(venueId)).depositPercent : null;
  const asDeposit = depositPercent !== null && due.every((b) => (b.depositPaid ?? 0) === 0);
  const owing = (b: Booking) => Math.round((b.totalPrice - b.sharesPaid) * 100) / 100;
  // Rounded exactly as the page showing it does (components/PayOnline.tsx).
  const charge = asDeposit ? Math.round(amount * depositPercent!) / 100 : amount;
  const billedFor = new Map<number, number>();
  let allotted = 0;
  due.forEach((b, i) => {
    const share = !asDeposit ? owing(b) : i === due.length - 1 ? Math.round((charge - allotted) * 100) / 100 : Math.round(owing(b) * depositPercent! / 100 * 100) / 100;
    allotted += share;
    billedFor.set(b.id, share);
  });

  // Pressing the button twice, or coming back to it, should not make a second
  // bill for the same thing.
  const ids = due.map((b) => b.id).sort((a, b) => a - b);
  const recruitment = !!await getDb().prepare(`SELECT id FROM bookings WHERE id IN (${ids.map(() => "?").join(",")})
    AND recruitment_resale_deadline IS NOT NULL LIMIT 1`).get(...ids);
  // One ordinary booking per converted payment page, including its later balance.
  if (recruitment && ids.length !== 1)
    return { ok: false, error: "Pay for the recruitment booking separately.", status: 409 };
  if (recruitment && charge <= 0)
    return { ok: false, error: "This payment amount must be greater than zero.", status: 409 };
  // A held booking stays held while they are on the payment page, and the
  // page closes when the hold does; one opened earlier is used again only
  // while it has time left.
  const held = due.some((b) => b.holdUntil);
  const first = due[0];
  const db = getDb();
  // A hold that has run out but is not yet swept gets no new page: whatever was paid on it would only be owed back.
  if (held && (await db.prepare(`SELECT 1 FROM bookings WHERE id IN (${due.map(() => "?").join(",")}) AND hold_until IS NOT NULL AND hold_until <= datetime('now') LIMIT 1`).get(...due.map((b) => b.id))))
    return { ok: false, error: "The time this booking was held for has run out. Book it again if it is still free.", code: "HOLD_LAPSED", status: 409 };
  const retry: StartResult = { ok: false, error: "This booking or its payment window changed. Refresh before paying.", status: 409 };
  // A short, committed database lease coordinates separate processes without
  // holding a transaction open during provider I/O. Never publish a stale response.
  const token = recruitment ? randomUUID() : null;
  if (token) {
    const claimed = await db.prepare(`INSERT INTO recruitment_checkout_openings (booking_id, token, lease_until)
      SELECT id, ?, clock_timestamp() + interval '2 minutes' FROM bookings WHERE id = ? AND recruitment_resale_deadline IS NOT NULL
      ON CONFLICT (booking_id) DO UPDATE SET token = EXCLUDED.token, lease_until = EXCLUDED.lease_until
      WHERE recruitment_checkout_openings.lease_until <= clock_timestamp() RETURNING token`).get(token, first.id);
    if (!claimed) return { ok: false, error: "A checkout is already opening for this booking. Try again shortly.", status: 409 };
  }
  // Called both before reuse and after provider I/O. Revalidate the original
  // customer credential, booking identity, venue, amount and held/paid state.
  const stillCurrent = async () => {
    const current = await findBooking(first.code, input.phone);
    if (!current || current.id !== first.id || (await getCourt(current.courtId))?.venueId !== venueId) return false;
    const row = await db.prepare(`SELECT released_unpaid, recruitment_resale_deadline FROM bookings WHERE id = ?`).get(first.id) as
      { released_unpaid: number; recruitment_resale_deadline: string | null } | undefined;
    return !!row?.recruitment_resale_deadline && Number(row.released_unpaid) !== 1 && current.status === "confirmed" &&
      current.paymentStatus === "unpaid" && !!current.holdUntil === held && toMinor(current.totalPrice - current.sharesPaid) === toMinor(amount) &&
      (!asDeposit || (current.depositPaid ?? 0) === 0);
  };
  const maxAge = held ? PAYMENT_PAGE_MINUTES - 5 : 23 * 60;
  const reuse = async (minutes: number) => pendingPaymentFor(ids, charge, minutes, asDeposit,
    recruitment ? { venueId, provider: account.provider } : undefined);
  const reused = (row: PaymentRow): StartResult => ({ ok: true, url: row.url, amount: charge, reused: true, ...(recruitment && asDeposit ? { deposit: true } : {}) });

  try {
    if (recruitment && await recruitmentCollectionBlocked(first.id))
      return { ok: false, error: "A payment dispute for this booking needs reconciliation before collecting again.", status: 409 };
    if (recruitment && !await stillCurrent()) return retry;
    if (recruitment && await getDb().prepare(`SELECT 1 FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
      WHERE pb.booking_id = ? AND p.recruitment_checkout = 1 AND p.status = 'pending' AND p.settlement_issue IS NOT NULL LIMIT 1`).get(ids[0]))
      return { ok: false, error: "A previous payment for this booking is awaiting verification. Check its status before paying again.", status: 409 };
    if (held || recruitment) {
      // Only staged recruitment conversions have this hard resale cutoff.
      // A gateway page needs its ordinary full payment window (Stripe's
      // minimum is 30 minutes). Don't open a fresh page that outlasts the
      // deadline, or restart an already-expired hold. An existing valid page
      // can still be reused; ordinary late-settlement/refund rules stand.
      const window = await recruitmentPaymentWindow(ids);
      if (window === "expired")
        return { ok: false, error: "This booking's payment hold has ended.", status: 409 };
      if (window === "reuseOnly") {
        const existing = await reuse(PAYMENT_PAGE_MINUTES - 5);
        if (existing && (!recruitment || !await recruitmentCollectionBlocked(first.id))) return reused(existing);
        return { ok: false, error: "There is not enough time left to open another payment page for this booking.", status: 409 };
      }
    }
    await extendHolds(ids);
    if (recruitment && !await stillCurrent()) return retry;
    const reusable = await reuse(maxAge);
    if (reusable && (!recruitment || !await recruitmentCollectionBlocked(first.id))) return reused(reusable);
    // Do not offer a competing deposit/full/provider page during the existing
    // page's ordinary reuse window. Older provider pages may still pay late.
    if (recruitment && await db.prepare(`SELECT 1 FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
      WHERE pb.booking_id = ? AND p.recruitment_checkout = 1 AND p.status = 'pending' AND p.page_closed_at IS NULL
        AND p.created_at > datetime('now', ?) LIMIT 1`).get(first.id, `-${maxAge} minutes`))
      return { ok: false, error: "Another payment page is open for this booking. Return to that payment before opening a different one.", status: 409 };
    // Recheck after the one-time extension; no fresh page on a stale hold,
    // different amount, or an already settled/cancelled converted booking.
    if (recruitment && (!await stillCurrent() || await recruitmentCollectionBlocked(first.id) || (await recruitmentPaymentWindow(ids)) !== "normal")) return retry;

    const court = (await getCourt(first.courtId))!;
    const what =
      due.length === 1
        ? `${court.name}, ${first.date} ${formatHour(first.startHour)}-${formatHour(first.endHour)}`
        : `${due.length} sessions, ${court.name}, from ${first.date}`;

    let bill;
    try {
      bill = await openCheckout(account, {
        amount: charge,
        name: first.name,
        email: first.email,
        mobile: first.phone ? toWhatsAppNumber(first.phone) : null,
        description: `${venue.name}: ${asDeposit ? `deposit, ${what}` : what} (${first.seriesCode && due.length > 1 ? first.seriesCode : first.code})`,
        // The customer comes back to the site they paid on; the gateway reports to ours.
        redirectUrl: `${await venueBaseUrl(venueId)}/payments/return`,
        reference: { label: "Booking", value: due.map((b) => b.code).join(" ") },
        ...(held ? { expiresInMinutes: PAYMENT_PAGE_MINUTES } : {}),
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "The payment page could not be opened.",
        status: 502,
      };
    }

    const issued = await db.transaction(async () => {
      // Fence the response in the same transaction that persists its bill.
      // If cancellation, erasure or another opener won, still track the known
      // provider reference for refund reconciliation, but never issue its URL.
      let valid = true;
      if (token) {
        const lease = await db.prepare(`SELECT token FROM recruitment_checkout_openings WHERE booking_id = ? AND token = ? AND lease_until > clock_timestamp() FOR UPDATE`).get(first.id, token);
        const booking = await db.prepare("SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(first.id);
        valid = !!lease && !!booking && await stillCurrent() && !await recruitmentCollectionBlocked(first.id) && (await recruitmentPaymentWindow(ids)) === "normal";
      }
      const info = await db
        .prepare(
          `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, deposit, recruitment_checkout, page_closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? THEN NULL ELSE datetime('now') END)`
        )
        .run(account.provider, bill.id, bill.url, venueId, charge, first.name, first.phone, asDeposit ? 1 : 0, recruitment ? 1 : 0, valid);
      const link = db.prepare(
        "INSERT INTO online_payment_bookings (payment_id, booking_id, amount) VALUES (?, ?, ?)"
      );
      for (const b of due) {
        if (!token || await db.prepare("SELECT id FROM bookings WHERE id = ?").get(b.id))
          await link.run(info.lastInsertRowid, b.id, billedFor.get(b.id)!);
      }
      return valid;
    })();
    if (!issued) return retry;
    return { ok: true, url: bill.url, amount: charge, reused: false, ...(asDeposit ? { deposit: true } : {}) };
  } finally {
    if (token) await db.prepare("DELETE FROM recruitment_checkout_openings WHERE booking_id = ? AND token = ?").run(first.id, token)
      .catch(err => console.error("[mysenam] converted checkout lease cleanup failed:", err));
  }
}

/**
 * A bill already made for exactly these bookings, still unpaid, and made
 * within `maxAgeMinutes` (so its page is still open: a day at most, which is
 * as long as Stripe keeps one).
 */
async function pendingPaymentFor(bookingIds: number[], amount: number, maxAgeMinutes: number, deposit = false,
  converted?: { venueId: number; provider: ProviderId }): Promise<PaymentRow | null> {
  const candidates = await getDb()
    .prepare(`
      SELECT p.* FROM online_payments p
       WHERE p.status = 'pending' AND p.purpose = 'booking' AND p.deposit = ${deposit ? 1 : 0} AND p.amount = ?
         AND p.created_at > datetime('now', '-${Math.round(maxAgeMinutes)} minutes')
         ${converted ? "AND p.recruitment_checkout = 1 AND p.page_closed_at IS NULL AND p.venue_id = ? AND p.provider = ?" : ""}
         AND p.id IN (SELECT payment_id FROM online_payment_bookings WHERE booking_id = ?)
       ORDER BY p.id DESC
    `)
    .all(amount, ...(converted ? [converted.venueId, converted.provider] : []), bookingIds[0]) as PaymentRow[];
  for (const row of candidates) {
    const linked = (
      await getDb()
        .prepare("SELECT booking_id FROM online_payment_bookings WHERE payment_id = ? ORDER BY booking_id")
        .all(row.id) as { booking_id: number }[]
    ).map((r) => r.booking_id);
    if (linked.length === bookingIds.length && linked.every((id, i) => id === bookingIds[i]))
      return row;
  }
  return null;
}

/**
 * Whose key checks a callback or redirect for this payment page, at this
 * gateway. A report that names a page made through another gateway is not
 * checked at all.
 */
export async function accountForBill(provider: string, billId: string): Promise<GatewayAccount | null> {
  const row = await getDb()
    .prepare("SELECT venue_id, purpose, provider, created_at FROM online_payments WHERE bill_id = ?")
    .get(billId) as { venue_id: number | null; purpose: string; provider: string; created_at: string } | undefined;
  if (!row || row.provider !== provider) return null;
  // A venue's fee was billed to the platform's account, and is checked with its key.
  // So was a venue's WhatsApp pack.
  if (row.purpose === "invoice" || row.purpose === "pack") {
    const platform = platformAccount();
    return platform?.provider === provider ? platform : null;
  }
  if (row.venue_id === null) return null;
  // Checked even when the venue has since switched online payment off: a page
  // it already sent can still be paid, and that money still arrived.
  const account = await accountRow(row.venue_id);
  // One the venue has since replaced or removed: checked with the account it was opened with, while that is kept (M32).
  if (!account || String(account.updated_at) > String(row.created_at)) {
    const retired = (await getDb()
      .prepare(
        `SELECT venue_id, provider, credentials, sandbox, 1 AS enabled, in_force_from AS updated_at FROM retired_payment_accounts
          WHERE venue_id = ? AND provider = ? AND in_force_from <= ? AND retired_at > ? AND keep_until > datetime('now')
          ORDER BY in_force_from DESC, retired_at LIMIT 1`
      )
      .get(row.venue_id, provider, row.created_at, row.created_at)) as AccountRow | undefined;
    if (retired) return readAccount(retired);
  }
  if (!account || account.provider !== provider) return null;
  return readAccount(account);
}

export interface Settled {
  payment: OnlinePayment;
  /** The bookings this payment settled just now. */
  newlyPaid: Booking[];
}

/**
 * Record what the gateway said about a bill, once.
 *
 * A gateway tells us by callback and by redirect, in either order, and retries a
 * callback it thinks failed — so this is safe to call any number of times. A
 * booking cancelled, or paid some other way, before the money arrived is not
 * marked paid twice: the amount is written down as owed back instead.
 *
 * "Paid" is believed for the amount the page asked for, not on its own: the figures the gateway reports are held
 * against the page's first (lib/payment-settlement.ts, ADR 0065). A match is settled below. More than was asked is
 * settled for what was asked and the excess recorded as owed back. Less, or a report that cannot be matched to the
 * page, is applied to nothing: the money received is recorded and owed back whole, and the payment goes on the list
 * of payments to check (`holdUnapplied`).
 */
export async function settleBill(result: PaymentResult): Promise<Settled | null> {
  const row = (await getDb().prepare("SELECT * FROM online_payments WHERE bill_id = ?").get(result.billId)) as PaymentRow | undefined;
  // A page that failed or is still open carries no money to check, and neither does a bill nobody here made.
  if (!row || !result.paid) return settleOnce(result);
  // A signed return whose amount could not be confirmed: nothing to apply, and nothing to let go either. Only the callback decides.
  if (result.unconfirmed) return { payment: await toPayment(row), newlyPaid: [] };
  const converted = row.recruitment_checkout === 1;
  // Neither a mismatched collection nor a missing/invalid/wrong-currency
  // amount is evidence that THIS venue received local money. Keep the bill
  // pending and visible for reconciliation; never infer a refundable sum.
  if (converted) {
    const issue = result.mismatch ?? (result.currency && result.currency.toUpperCase() !== region().currency.code ? "currency" :
      (!Number.isSafeInteger(result.billedMinor) || (result.billedMinor ?? 0) <= 0 ||
       !Number.isSafeInteger(result.receivedMinor) || (result.receivedMinor ?? 0) <= 0 || !result.currency ? "unverified" : null));
    if (issue) {
      // An amount-less repeat after a valid settlement is not new evidence.
      if (row.status === "pending" || result.mismatch || issue === "currency")
        await flagConvertedEvidence(row, issue);
      return { payment: await reread(row.id), newlyPaid: [] };
    }
    if (row.status === "paid") {
      // A later contradictory report must be investigated, never silently
      // rewrite a previously allocated amount or create another refund.
      if (result.billedMinor !== toMinor(row.billed_amount ?? row.amount))
        await flagConvertedEvidence(row, "bill_amount");
      else if (row.received_amount != null && result.receivedMinor !== toMinor(row.received_amount))
        await flagConvertedEvidence(row, result.receivedMinor! < toMinor(row.received_amount) ? "short_after_settled" : "unverified");
      return { payment: await reread(row.id), newlyPaid: [] };
    }
  }
  const check = assessSettlement(converted ? { amount: row.billed_amount ?? row.amount } : row, result);
  const applied = row.status === "paid";
  if (check.kind === "hold" && !applied && (await holdUnapplied(row, result, check))) {
    if (converted && row.venue_id !== null && row.settlement_issue) await clearResolvedPaymentEvidenceAlert(row.id, row.venue_id, true).catch((err) => console.error("[mysenam] refreshing resolved payment evidence alert failed:", err));
    return { payment: await reread(row.id), newlyPaid: [] };
  }
  const settled = await settleOnce(result, check);
  // Written down once, under the guard that nothing was recorded: a repeat, or a redirect after the callback, adds nothing.
  if (!converted) await recordReceived(row, check, applied || check.kind === "hold");
  else if (row.venue_id !== null) await clearResolvedPaymentEvidenceAlert(row.id, row.venue_id, !!row.settlement_issue).catch((err) => console.error("[mysenam] clearing resolved payment evidence alert failed:", err));
  // Converted payments have already recorded the observation and any liability
  // atomically. A later inconsistent report needs human reconciliation, not a
  // second automatic allocation or change to the amount already held.
  return settled;
}

/** Record uncertainty without making up money or changing a booking. */
async function flagConvertedEvidence(row: PaymentRow, issue: SettlementIssue): Promise<void> {
  const done = await getDb().prepare(`UPDATE online_payments SET settlement_issue = ?, settlement_issue_at = datetime('now'),
      settlement_reviewed_at = NULL, settlement_reviewed_by = NULL, settlement_review_note = NULL
    WHERE id = ? AND recruitment_checkout = 1 AND ((status = 'pending' AND settlement_issue IS DISTINCT FROM ?) OR (status = 'paid' AND ? AND settlement_issue IS NULL))`)
    .run(issue, row.id, issue, row.status === "paid");
  if (done.changes !== 1) return;
  await logSettlement(row.venue_id, `Converted payment ${row.id} (${row.bill_id}) needs evidence reconciliation (${issue}); no automatic change to received money or refund liability.`)
    .catch((err) => console.error("[mysenam] recording converted evidence issue failed:", err));
  await alertPaymentToCheck(row.id);
}

/**
 * The money arrived but is not what the page asked for (or cannot be matched to it): nothing is applied. The payment
 * is claimed once (the same claim a settlement makes, so a callback repeated or two at once hold it once), recorded as
 * what was received (`amount` becomes that, `billed_amount` keeps what was asked), all of it owed back, and flagged for
 * staff; what the page was for (a booking, a pass, a membership, a top-up) is left as it was, a purchase it was
 * holding is let go, and a subscription it started is stopped. Billplz refunds stay manual: staff refund from
 * *Refunds owed*. Returns false when someone else had already claimed it.
 */
async function holdUnapplied(row: PaymentRow, result: PaymentResult, check: Extract<Assessment, { kind: "hold" }>): Promise<boolean> {
  const db = getDb();
  const receivedMinor = check.receivedMinor;
  // What is treated as received: what the gateway said; failing that what the bill is said to be for; failing that what was asked.
  // Converted callers must have verified positive local-currency evidence.
  if (row.recruitment_checkout === 1 && (receivedMinor === null || !Number.isSafeInteger(receivedMinor) || receivedMinor <= 0)) return false;
  const kept = fromMinor(receivedMinor ?? result.billedMinor ?? toMinor(row.amount));
  let held = false;
  await db.transaction(async () => {
    held = false;
    const claimed = await db
      .prepare(
        `UPDATE online_payments
            SET status = 'paid', paid_at = datetime('now'), received_amount = ?, billed_amount = amount, amount = ?, refund_due = ?,
                settlement_issue = ?, settlement_issue_at = datetime('now'),
                settlement_reviewed_at = NULL, settlement_reviewed_by = NULL, settlement_review_note = NULL
          WHERE id = ? AND status = 'pending'`
      )
      .run(receivedMinor === null ? null : fromMinor(receivedMinor), kept, kept, check.issue, row.id);
    if (claimed.changes !== 1) return;
    if (row.recruitment_checkout === 1) await db.prepare("UPDATE online_payments SET recruitment_applied_amount = 0 WHERE id = ?").run(row.id);
    held = true;
    await logSettlement(
      row.venue_id,
      `Payment ${row.id} (${row.bill_id}) was not applied: ${money(kept)} received against ${money(Number(row.amount))} asked, ${ISSUE_ENGLISH[check.issue]}; ${money(kept)} is owed back`
    );
  })();
  if (!held) return false;
  // The owners are told it is on the list to check (once: only the callback that claimed the payment gets here).
  await alertPaymentToCheck(row.id);
  // What the page was for does not happen; what it was holding is let go.
  if (row.purpose === "membership") await releaseForPayment(row.id, "not_applied");
  if (row.purpose === "pass") await db.prepare("UPDATE online_payments SET page_closed_at = COALESCE(page_closed_at, datetime('now')) WHERE id = ?").run(row.id);
  if (row.purpose === "coach" && row.coach_change_id) await (await import("./lesson-coaches")).releaseCoachPage(row.coach_change_id, row.coach_attempt ?? null);
  if (result.subscriptionId) {
    await db.prepare("UPDATE online_payments SET subscription_id = ? WHERE id = ?").run(result.subscriptionId, row.id);
    await stopSubscription(result.subscriptionId, "bought_nothing");
  }
  await tellPayerNotApplied(row.id);
  return true;
}

/** Tell the payer (by email, to an address their account has proved) that a payment was not applied. Never throws: the payment is recorded already. */
async function tellPayerNotApplied(paymentId: number): Promise<void> {
  try {
    await (await import("./notify")).notifyPaymentNotApplied(paymentId);
  } catch (err) {
    console.error(`[mysenam] the payer of payment ${paymentId} could not be told it was not applied:`, err);
  }
}

/**
 * When the payer paid, as a hold judges it: the gateway's own time where its signed report gives one that can be
 * believed (a callback can be retried for hours, and a payment made inside a hold is not late because the gateway was
 * slow to say so), else now. Never earlier than the page was opened, never in the future. UTC, as holds are stored
 * ("2026-11-07 10:00:00").
 */
export function paidInstant(reported: string | null | undefined, pageOpened: string | null | undefined, now = new Date()): string {
  const utc = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  if (!reported) return utc(now);
  // Billplz writes "2026-11-07 10:00:00 +0800"; others an ISO time.
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/.exec(reported.trim());
  const at = new Date(m ? `${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}` : reported);
  if (Number.isNaN(at.getTime()) || at.getTime() > now.getTime() + 60_000) return utc(now);
  if (pageOpened && utc(at) < String(pageOpened).slice(0, 19)) return utc(now);
  return utc(at);
}

async function settleOnce(result: PaymentResult, check?: Assessment): Promise<Settled | null> {
  const db = getDb();
  const row = await db.prepare("SELECT * FROM online_payments WHERE bill_id = ?").get(result.billId) as
    | PaymentRow
    | undefined;
  if (!row) return null;
  // A membership's payment failed or lapsed: the purchase holds nobody now (lib/membership-purchases.ts).
  if (!result.paid && row.purpose === "membership" && row.status === "pending") await releaseForPayment(row.id);
  // A pass's page failed or expired: it is not offered again; a pass is made only when money comes in (lib/pass-purchases.ts).
  if (!result.paid && row.purpose === "pass" && row.status === "pending")
    await db.prepare("UPDATE online_payments SET page_closed_at = COALESCE(page_closed_at, datetime('now')) WHERE id = ?").run(row.id);
  // A coach's difference: the page failed or expired, the difference stays owed and the counter may take it.
  if (!result.paid && row.purpose === "coach" && row.status === "pending" && row.coach_change_id)
    await (await import("./lesson-coaches")).releaseCoachPage(row.coach_change_id, row.coach_attempt ?? null);
  if (!result.paid || row.status === "paid") return { payment: await toPayment(row), newlyPaid: [] };

  if (row.purpose === "coach") {
    const coaches = await import("./lesson-coaches");
    let paidNow = false;
    await db.transaction(async () => {
      // The lesson's booking first, as the counter and a cancellation take it, then the payment.
      if (row.coach_change_id) await coaches.lockLessonOfChange(row.coach_change_id);
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      // Paid at the counter or on another page meanwhile, the lesson cancelled, or given to another coach since:
      // owed back, with no receipt, as a second payment for anything is (M12).
      paidNow =
        row.coach_change_id != null &&
        (await coaches.claimCoachDifference(row.coach_change_id, { id: row.id, amount: Number(row.amount), paidVia: paidVia("online", gatewayFor(row.provider)?.name) }));
      if (!paidNow) await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    if (paidNow) await coaches.notifyCoachDifferencePaid(row.coach_change_id!);
    return { payment: await reread(row.id), newlyPaid: [] };
  }

  if (row.purpose === "addon") {
    const extras = await import("./addon-purchases");
    let paidNow = false;
    await db.transaction(async () => {
      // The booking first, as the counter and a cancellation take it, then the payment.
      if (row.addon_purchase_id) await extras.lockBookingOfPurchase(row.addon_purchase_id);
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      // Taken at the counter or on another page meanwhile, taken off, or the booking gone: owed back, with no receipt (M12).
      paidNow = row.addon_purchase_id != null && (await extras.claimAddonPurchase(row.addon_purchase_id, { id: row.id, amount: Number(row.amount) }));
      if (!paidNow) await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    if (paidNow) await extras.receiptAddonPurchase(row.addon_purchase_id!);
    return { payment: await reread(row.id), newlyPaid: [] };
  }

  if (row.purpose === "entry") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes === 0) return;
      // Withdrawn, the tournament called off, or the fee already paid (at the
      // counter, or on another page) while they paid: owed back, and no
      // second receipt — one payment is the fee, the other is the customer's.
      const entry = (await db
        .prepare(
          `SELECT e.status, e.paid_at, t.status AS t_status FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ?`
        )
        .get(row.tournament_entry_id)) as { status: string; paid_at: string | null; t_status: string } | undefined;
      if (!entry || entry.status === "withdrawn" || entry.t_status === "cancelled" || entry.paid_at !== null)
        await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
      else {
        await db.prepare("UPDATE tournament_entries SET paid_at = datetime('now') WHERE id = ?").run(row.tournament_entry_id);
        const sale = await entrySale(row.tournament_entry_id!);
        if (sale) await receiptPayment(row, { description: sale.description, userId: sale.userId, taxable: true });
      }
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "league") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes === 0) return;
      // Left the league, or paid at the counter, while they paid: owed back.
      const place = (await db.prepare("SELECT withdrawn_at, paid_at FROM league_places WHERE id = ?").get(row.league_place_id)) as
        | { withdrawn_at: string | null; paid_at: string | null }
        | undefined;
      if (!place || place.withdrawn_at !== null || place.paid_at !== null)
        await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
      else {
        await db.prepare("UPDATE league_places SET paid_at = datetime('now') WHERE id = ?").run(row.league_place_id);
        const sale = await placeSale(row.league_place_id!);
        if (sale) await receiptPayment(row, { description: sale.description, userId: sale.userId, taxable: true });
      }
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "share") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes === 1) await settleShare(row);
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "split") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1 || !row.split_id) return;
      const { countSplitShare } = await import("./splits");
      const counted = await countSplitShare(row.id, row.split_id, Number(row.amount));
      // Receipted either way: money was taken; one owed back is credited.
      await receiptPayment(row, { description: said("srv.line.splitShare"), userId: null, taxable: true });
      if (!counted) await creditReceipt(`payment:${row.id}`, "receipt.why.refunded");
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "membership") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      const made = await makePaidMembership(row, result.paidAt);
      if (made !== null) await db.prepare("UPDATE online_payments SET membership_id = ? WHERE id = ?").run(made, row.id);
      // The plan went, the account went, or a second payment for the same
      // months came in: nothing to give for it, so it is owed back.
      else await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
      // The first charge of a membership that renews itself: from now on the gateway charges each period.
      if (result.subscriptionId && made !== null)
        await db
          .prepare(
            `INSERT INTO membership_subscriptions (venue_id, user_id, plan_id, provider, subscription_id, membership_id)
             VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (subscription_id) DO NOTHING`
          )
          .run(row.venue_id, row.member_user_id, row.membership_plan_id, row.provider, result.subscriptionId, made);
      if (result.subscriptionId)
        await db.prepare("UPDATE online_payments SET subscription_id = ? WHERE id = ?").run(result.subscriptionId, row.id);
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    // Paid for nothing it can give: no more charges either.
    if (fresh.membership_id == null && fresh.subscription_id) await stopSubscription(fresh.subscription_id, "bought_nothing");
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "pass") {
    let made: number | null = null;
    await db.transaction(async () => {
      // The claim is the lock: the callback and the return, each repeated, race for it, and one wins.
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      // Issued from its product, at the price paid, its receipt the pass's own as at the counter (lib/pass-purchases.ts).
      const issued = await passForPayment(row, paidVia("online", gatewayFor(row.provider)?.name) ?? undefined);
      if (issued.passId !== null) {
        await db.prepare("UPDATE online_payments SET pass_id = ? WHERE id = ?").run(issued.passId, row.id);
        made = issued.passId;
      }
      // The product, the account or the person it was for went, or the account no longer acts for them: owed back.
      else await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    const fresh = (await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id)) as PaymentRow;
    if (made !== null) {
      const pass = await getPassById(made);
      const { logAction } = await import("./activity");
      if (pass)
        await logAction(
          { id: null, name: fresh.payer_name ?? "Customer" },
          {
            venueId: pass.venueId,
            action: "pass.bought_online",
            detail: `${pass.code}, ${pass.name}${pass.holderParticipantName ? ` for ${pass.holderParticipantName}` : ""}, ${money(Number(fresh.amount))}, ${gatewayFor(fresh.provider)?.name ?? fresh.provider} ${fresh.bill_id}`,
          }
        );
    }
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "topup") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes === 1 && row.topup_user_id) {
        // The credit is the venue's to honour where credit is per venue;
        // spendable anywhere on a single business's own copy.
        await db
          .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, venue_id) VALUES (?, ?, ?, ?, ?)")
          .run(row.topup_user_id, row.amount, ...withPhrase(said("srv.wallet.onlineTopUp")), creditScope() === "venue" ? row.venue_id : null);
        await receiptPayment(row, {
          description: said("srv.line.credit", { what: said("srv.line.onlineTopUp") }),
          userId: row.topup_user_id,
          // Credit is taxed when it is spent, on what it buys.
          taxable: false,
          note: row.venue_id !== null && (await venueTax(row.venue_id)).registered ? "receipt.creditNoTax" : null,
        });
      } else if (claimed.changes === 1) {
        // The account went away while they paid: owed back.
        await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
      }
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "voucher") {
    let bought: Voucher | null = null;
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1 || row.voucher_id == null) return;
      bought = await activateVoucher(row.voucher_id, paidVia("online", gatewayFor(row.provider)?.name));
      if (bought)
        await receiptPayment(row, {
          description: said("srv.line.voucher", { code: bought.code }),
          userId: null,
          // Taxed when it is spent, on what it buys, like the credit it becomes.
          taxable: false,
          note: row.venue_id !== null && (await venueTax(row.venue_id)).registered ? "receipt.creditNoTax" : null,
        });
      // Nothing to give for it (the voucher went): owed back.
      else await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    if (bought) await sendVoucher(bought);
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "pack") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      // A pack already paid (by hand, or on another page) or called off: this payment is owed back.
      if (row.pack_id === null || !(await settlePack(row.pack_id, "online")))
        await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  if (row.purpose === "invoice") {
    await db.transaction(async () => {
      const claimed = await db
        .prepare("UPDATE online_payments SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status = 'pending'")
        .run(row.id);
      if (claimed.changes !== 1) return;
      // An invoice already paid (marked by the owner, or on another page) or voided: owed back.
      if (row.invoice_id === null || !(await settleInvoice(row.invoice_id)))
        await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    })();
    const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }

  const converted = row.recruitment_checkout === 1;
  if (converted && (!check || check.kind === "hold")) return { payment: await reread(row.id), newlyPaid: [] };
  const paidAt = new Date().toISOString();
  const newlyPaid: number[] = [];
  // Bookings a deposit was just paid on: held no longer, the rest due at the counter.
  const deposited: number[] = [];
  // A booking this payment came too late for: its hold had run out (let go already, or not yet, on the scheduler's tick).
  let lapsed = false;
  const clearedConvertedHolds = new Set<number>();
  let convertedOver = false;
  let lostConversion = false;
  await db.transaction(async () => {
    // Each serializable retry must describe only its own committed writes.
    newlyPaid.length = 0;
    deposited.length = 0;
    clearedConvertedHolds.clear();
    lapsed = false;
    convertedOver = false;
    lostConversion = false;
    // Same lock order as the desk: booking first, then its payment. A
    // serializable retry observes the winning counter/online decision and
    // any pages that were retired in that same transaction.
    if (converted) await db.prepare(`SELECT b.id FROM bookings b JOIN online_payment_bookings pb ON pb.booking_id = b.id
      WHERE pb.payment_id = ? ORDER BY b.id FOR UPDATE OF b`).all(row.id);
    const claimed = await db
      .prepare(converted ? `UPDATE online_payments SET status = 'paid', paid_at = ?, settlement_issue = NULL, settlement_issue_at = NULL,
          settlement_reviewed_at = NULL, settlement_reviewed_by = NULL, settlement_review_note = NULL WHERE id = ? AND status = 'pending'`
        : "UPDATE online_payments SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending'")
      .run(paidAt, row.id);
    if (claimed.changes === 0) return;

    const linked = await db
      .prepare(`
        SELECT b.id, b.status, b.payment_status, b.total_price::float AS total_price, b.shares_paid::float AS shares_paid,
               b.deposit_paid::float AS deposit_paid, pb.amount::float AS billed, b.released_unpaid,
               b.hold_until, b.recruitment_resale_deadline,
               CASE WHEN b.hold_until IS NOT NULL AND b.hold_until < ?
                     AND (b.recruitment_resale_deadline IS NOT NULL OR NOT EXISTS (SELECT 1 FROM approval_requests ar WHERE ar.booking_id = b.id)) THEN 1 ELSE 0 END AS expired
          FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id
         WHERE pb.payment_id = ?
      `)
      .all(paidInstant(result.paidAt, row.created_at), row.id) as {
      id: number;
      status: string;
      payment_status: string;
      total_price: number;
      shares_paid: number;
      deposit_paid: number;
      billed: number | null;
      released_unpaid: number | null;
      hold_until: string | null;
      recruitment_resale_deadline: string | null;
      expired: number;
    }[];
    // A counter payment may have retired the page after the callback first
    // read it. Read its closure under the claimed payment row, not the stale
    // outer snapshot. A retired or unlinked page must never keep money.
    const closed = converted ? await db.prepare("SELECT page_closed_at FROM online_payments WHERE id = ?").get(row.id) as
      { page_closed_at: string | null } | undefined : undefined;
    if (converted && (closed?.page_closed_at != null || linked.length !== 1 || linked[0].recruitment_resale_deadline === null ||
        linked[0].billed === null || toMinor(linked[0].billed) !== toMinor(row.amount) || await recruitmentCollectionBlocked(linked[0].id))) {
      await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
      convertedOver = await recordConvertedAmount(row, check!);
      lostConversion = true;
      return;
    }
    let owed = 0;
    let applied = 0; // Actual sale allocation, not the amount of the linked page.
    // A payment is never taken into a booking whose hold has run out, and never brings one back (ADR 0065): the money is
    // owed back, and what becomes of the booking is the hold's own doing: let go (below), for somebody else to book through
    // the ordinary availability and consent flow. A booking made on approval has its own late-payment rule (lib/approvals.ts).
    const wasLapsed = (b: { expired: number; released_unpaid: number | null }) => Number(b.expired) === 1 || Number(b.released_unpaid) === 1;
    if (row.deposit === 1) {
      // A deposit counts towards the booking like a share, on its own receipt; the booking stays unpaid
      // for the rest. Not for one cancelled, paid already, or with a deposit on it from another page.
      for (const b of linked) {
        const due = Math.round((Number(b.total_price) - Number(b.shares_paid)) * 100) / 100;
        const billed = Number(b.billed ?? 0);
        if (b.status === "confirmed" && b.payment_status === "unpaid" && Number(b.deposit_paid) === 0 && billed <= due + 0.005 && Number(b.expired) !== 1 &&
            (!converted || (billed > 0 && !wasLapsed(b)))) {
          // Converted deposit and hold clearance commit together.
          await db
            .prepare("UPDATE bookings SET shares_paid = shares_paid + ?, deposit_paid = deposit_paid + ?, hold_until = CASE WHEN ? THEN NULL ELSE hold_until END WHERE id = ?")
            .run(billed, billed, converted, b.id);
          if (converted) {
            applied += billed;
            await db.prepare("UPDATE bookings SET recruitment_deposit_payment_id = ? WHERE id = ?").run(row.id, b.id);
            if (b.hold_until !== null) clearedConvertedHolds.add(b.id);
          }
          deposited.push(b.id);
        } else {
          owed += billed;
          if (wasLapsed(b)) lapsed = true;
        }
      }
      if (owed > 0)
        await db
          .prepare("UPDATE online_payments SET refund_due = LEAST(amount, refund_due + ?) WHERE id = ?")
          .run(Math.round(owed * 100) / 100, row.id);
      if (lapsed)
        await db
          .prepare("UPDATE online_payments SET settlement_issue = COALESCE(settlement_issue, 'hold_lapsed'), settlement_issue_at = COALESCE(settlement_issue_at, datetime('now')) WHERE id = ?")
          .run(row.id);
      if (deposited.length > 0) {
        const codes = (await db
          .prepare(`SELECT code FROM bookings WHERE id IN (${deposited.map(() => "?").join(",")}) ORDER BY id`)
          .all(...deposited)) as { code: string }[];
        await receiptPayment(
          { ...row, amount: Math.round((Number(row.amount) - owed) * 100) / 100 },
          { description: said("srv.line.deposit", { codes: codes.map((c) => c.code).join(", ") }), userId: null, taxable: true }
        );
      }
      if (converted) convertedOver = await recordConvertedAmount(row, check!, applied);
      return;
    }
    for (const b of linked) {
      const due = Math.round((Number(b.total_price) - Number(b.shares_paid)) * 100) / 100;
      // What this page asked for it; a page made before that was recorded asked what it cost.
      const billed = b.billed === null ? due : Number(b.billed);
      if (b.status === "confirmed" && b.payment_status === "unpaid" && billed >= due - 0.005 && Number(b.expired) !== 1 && (!converted || !wasLapsed(b))) {
        await db.prepare(
          "UPDATE bookings SET payment_status = 'paid', paid_at = ?, paid_via = 'online', hold_until = CASE WHEN ? THEN NULL ELSE hold_until END WHERE id = ?"
        ).run(paidAt, converted, b.id);
        if (converted) {
          applied += due;
          await db.prepare("UPDATE bookings SET recruitment_full_payment_id = ? WHERE id = ?").run(row.id, b.id);
          if (b.hold_until !== null) clearedConvertedHolds.add(b.id);
        }
        newlyPaid.push(b.id);
        // It came down while the page was open (a promo code, a cheaper time): the difference is owed back,
        // and what the payment keeps for it is what it now costs.
        if (billed > due + 0.005) {
          owed += billed - due;
          await db.prepare("UPDATE online_payment_bookings SET amount = ? WHERE payment_id = ? AND booking_id = ?").run(due, row.id, b.id);
        }
      } else {
        // Cancelled, paid another way, dearer than the page asked, or its hold run out: none of it is kept for this booking.
        owed += billed;
        if (wasLapsed(b)) lapsed = true;
      }
    }
    if (owed > 0)
      await db
        .prepare("UPDATE online_payments SET refund_due = LEAST(amount, refund_due + ?) WHERE id = ?")
        .run(Math.round(owed * 100) / 100, row.id);
    if (lapsed)
      await db
        .prepare("UPDATE online_payments SET settlement_issue = COALESCE(settlement_issue, 'hold_lapsed'), settlement_issue_at = COALESCE(settlement_issue_at, datetime('now')) WHERE id = ?")
        .run(row.id);
    if (converted) convertedOver = await recordConvertedAmount(row, check!, applied);
  })();
  // Money and its refund liability are durable before telling anybody.
  if (lostConversion) {
    await logSettlement(row.venue_id, `Payment ${row.id} (${row.bill_id}) had no payable exact single converted booking or was closed for application; the entire payment is owed back`)
      .catch((err) => console.error("[mysenam] recording lost conversion settlement failed:", err));
    await tellPayerNotApplied(row.id);
  }
  if (convertedOver && check?.kind === "over") {
    await logSettlement(row.venue_id, `Payment ${row.id} (${row.bill_id}): ${money(Number(row.amount))} asked, ${money(fromMinor(check.receivedMinor))} received; ${money(fromMinor(check.excessMinor))} is owed back`).catch((err) => console.error("[mysenam] recording converted overpayment failed:", err));
    await alertPaymentToCheck(row.id);
  }
  if (lapsed) {
    // A booking whose hold ran out but that the tick has not let go yet is let go now (the waiting list offered the slot),
    // and the payer is told their money is owed back and the booking was not confirmed.
    await releaseExpiredHolds().catch((err) => console.error("[mysenam] letting go of lapsed holds after a late payment failed:", err));
    await logSettlement(row.venue_id, `Payment ${row.id} (${row.bill_id}) came after the booking's hold was let go: ${money(Number(row.amount))} is owed back and the booking was not confirmed`);
    await alertPaymentToCheck(row.id);
    await tellPayerNotApplied(row.id);
  }

  const fresh = await db.prepare("SELECT * FROM online_payments WHERE id = ?").get(row.id) as PaymentRow;
  // A deposit on a held booking: it stands now, and is confirmed as one paid in full would be.
  if (deposited.length > 0) {
    const holding: Booking[] = [];
    for (const id of deposited) {
      const b = await bookingById(id);
      if (b && (b.holdUntil || clearedConvertedHolds.has(id)) && (!converted || b.status === "confirmed")) holding.push(b);
    }
    if (holding.length > 0) {
      if (!converted) await db.prepare(`UPDATE bookings SET hold_until = NULL WHERE id IN (${holding.map(() => "?").join(",")})`).run(...holding.map((b) => b.id));
      for (const group of Map.groupBy(holding, (b) => b.seriesCode ?? b.groupCode ?? b.code).values()) {
        const stored = (await db.prepare("SELECT locale FROM bookings WHERE id = ?").get(group[0].id)) as { locale: string | null };
        await notifyBookingConfirmed(
          group.map((b) => ({ ...b, holdUntil: null })),
          isLocale(stored.locale) ? stored.locale : "en",
          group.length > 1 ? group[0].seriesCode : null
        );
      }
    }
    // Made for a ladder challenge: confirmed now, so attached to it as its code would be, or its booker told why not (lib/ladders.ts).
    await challengeBookingsConfirmed(holding.map((b) => b.id));
    // A booking made on approval: its application follows (lib/approvals.ts).
    await (await import("./approvals")).approvalPaymentSettled(row.id);
    return { payment: await toPayment(fresh), newlyPaid: [] };
  }
  const bookings: Booking[] = [];
  for (const id of newlyPaid) {
    const b = await bookingById(id);
    if (b && (!converted || b.status === "confirmed")) bookings.push(b);
  }
  // Held until paid: it stands now, and this is the confirmation the
  // customer was waiting for, calendar invite and all. Anything else gets a
  // receipt, by email, for what was just paid.
  const held = bookings.filter((b) => b.holdUntil || clearedConvertedHolds.has(b.id));
  if (held.length > 0) {
    if (!converted) await db
      .prepare(`UPDATE bookings SET hold_until = NULL WHERE id IN (${held.map(() => "?").join(",")})`)
      .run(...held.map((b) => b.id));
    for (const group of Map.groupBy(held, (b) => b.seriesCode ?? b.groupCode ?? b.code).values()) {
      const stored = (await db.prepare("SELECT locale FROM bookings WHERE id = ?").get(group[0].id)) as { locale: string | null };
      await notifyBookingConfirmed(
        group.map((b) => ({ ...b, holdUntil: null })),
        isLocale(stored.locale) ? stored.locale : "en",
        group.length > 1 ? group[0].seriesCode : null
      );
    }
  }
  await notifyPaid(
    bookings.filter((b) => !b.holdUntil && !clearedConvertedHolds.has(b.id)),
    "online"
  );
  // Made for a ladder challenge and held until paid: confirmed now, so attached to it as its code would be, or its booker told why not (lib/ladders.ts).
  await challengeBookingsConfirmed(held.map((b) => b.id));
  // A booking made on approval: its application follows, and a payment that came after its hold
  // was let go becomes the booking again where it still can (lib/approvals.ts).
  await (await import("./approvals")).approvalPaymentSettled(row.id);
  return { payment: await reread(row.id), newlyPaid: bookings };
}

/**
 * Keep actual money and excess refund liability inside the converted
 * booking settlement transaction, without the ordinary postcommit recorder.
 */
async function recordConvertedAmount(row: PaymentRow, check: Assessment, applied = 0): Promise<boolean> {
  if (check.kind === "match" && check.receivedMinor !== null) {
    await getDb().prepare("UPDATE online_payments SET received_amount = ?, recruitment_applied_amount = ? WHERE id = ? AND received_amount IS NULL AND status = 'paid'")
      .run(fromMinor(check.receivedMinor), roundMoney(applied), row.id);
  } else if (check.kind === "over") {
    const done = await getDb().prepare(`
      UPDATE online_payments SET received_amount = ?, billed_amount = amount, amount = ?, refund_due = refund_due + ?, recruitment_applied_amount = ?,
        settlement_issue = COALESCE(settlement_issue, 'overpaid'), settlement_issue_at = COALESCE(settlement_issue_at, datetime('now'))
        WHERE id = ? AND received_amount IS NULL AND status = 'paid'
    `).run(fromMinor(check.receivedMinor), fromMinor(check.receivedMinor), fromMinor(check.excessMinor), roundMoney(applied), row.id);
    return done.changes === 1;
  }
  return false;
}

/**
 * Bookings held for payment that are confirmed now: a ladder challenge kept on any of them is attached (lib/ladders.ts
 * `settleChallengeBooking`). Never fails the payment: a failure is left to the scheduler's sweep, and the booking stands.
 */
async function challengeBookingsConfirmed(bookingIds: number[]): Promise<void> {
  if (bookingIds.length === 0) return;
  const { settleChallengeBooking } = await import("./ladders");
  for (const id of bookingIds)
    await settleChallengeBooking(id, { tell: true }).catch((err) => console.error("[mysenam] attaching a challenge's booking after its payment failed:", err));
}

/** Receipt an online payment for something other than court time, as it settles. */
async function receiptPayment(
  row: PaymentRow,
  sale: { description: string | StaffText; userId: number | null; taxable: boolean; note?: string | null }
): Promise<void> {
  const lines: Line[] = [
    typeof sale.description === "string" ? { description: sale.description, amount: Number(row.amount) } : saidLine(sale.description, Number(row.amount)),
  ];
  await issueReceipt({
    source: `payment:${row.id}`,
    venueId: row.venue_id,
    userId: sale.userId,
    name: row.payer_name ?? "Customer",
    phone: row.payer_phone,
    lines,
    paidVia: paidVia("online", gatewayFor(row.provider)?.name),
    taxable: sale.taxable,
    note: sale.note ?? null,
  });
}

async function bookingById(id: number): Promise<Booking | null> {
  const row = await getDb().prepare("SELECT code, phone FROM bookings WHERE id = ?").get(id) as
    | { code: string; phone: string }
    | undefined;
  return row ? await findBooking(row.code, row.phone) : null;
}

// ------------------------------------------------------------ for staff

export async function listOnlinePayments(venueId: number, limit = 50): Promise<OnlinePayment[]> {
  const rows = (await getDb()
    .prepare(
      "SELECT * FROM online_payments WHERE venue_id = ? AND purpose = 'booking' ORDER BY id DESC LIMIT ?"
    )
    .all(venueId, limit)) as PaymentRow[];
  return Promise.all(rows.map(toPayment));
}

/**
 * Payments to the venue with money still to go back, oldest first: bookings
 * cancelled after paying, and fees, shares and top-ups paid for something
 * that had gone by the time the money came in. Not the venue's own invoice
 * or WhatsApp packs, which it paid the platform.
 */
export async function refundsOwed(venueId: number): Promise<OnlinePayment[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.*, v.refund_within_days FROM online_payments p JOIN venues v ON v.id = p.venue_id
        WHERE p.venue_id = ? AND p.purpose NOT IN ('invoice', 'pack') AND p.refund_due > p.refunded ORDER BY p.id`
    )
    .all(venueId)) as (PaymentRow & { refund_seen_at: string | null; refund_within_days: number })[];
  const zone = (await zoneSettings(venueId))?.zone;
  return Promise.all(rows.map(async (r) => ({ ...(await toPayment(r)), owed: refundClock(r.refund_seen_at, r.refund_within_days, new Date(), zone) })));
}

/** A venue's refunds past the date its customers were told. */
export interface OverdueRefunds {
  venueId: number;
  venueName: string;
  count: number;
  amount: number;
  oldestDays: number;
}

/** Refunds owed longer than each venue says they take, for the venues given (null: every venue). */
export async function overdueRefunds(venueIds: number[] | null, now = new Date()): Promise<OverdueRefunds[]> {
  if (venueIds && venueIds.length === 0) return [];
  const only = venueIds ? ` AND p.venue_id IN (${venueIds.map(() => "?").join(",")})` : "";
  const rows = (await getDb()
    .prepare(
      `SELECT p.venue_id, v.name AS venue_name, v.refund_within_days, p.refund_seen_at, (p.refund_due - p.refunded)::float AS owed
         FROM online_payments p JOIN venues v ON v.id = p.venue_id
        WHERE p.refund_due > p.refunded AND p.status = 'paid' AND p.purpose NOT IN ('invoice', 'pack') AND p.refund_seen_at IS NOT NULL${only}
        ORDER BY p.venue_id, p.id`
    )
    .all(...(venueIds ?? []))) as { venue_id: number; venue_name: string; refund_within_days: number; refund_seen_at: string; owed: number }[];
  const byVenue = new Map<number, OverdueRefunds>();
  for (const r of rows) {
    const clock = refundClock(r.refund_seen_at, r.refund_within_days, now);
    if (!clock.overdue) continue;
    const v = byVenue.get(r.venue_id) ?? { venueId: r.venue_id, venueName: r.venue_name, count: 0, amount: 0, oldestDays: 0 };
    v.count++;
    v.amount = roundMoney(v.amount + r.owed);
    v.oldestDays = Math.max(v.oldestDays, clock.days);
    byVenue.set(r.venue_id, v);
  }
  return [...byVenue.values()];
}

/** Where a customer's money paid online for a booking stands, once any of it is owed back. */
/**
 * Where a refund stands. owed: nothing done yet, within the date the
 * venue gives; overdue: past it; requested: asked of the payment provider,
 * no answer yet; processing: accepted by the provider, not yet settled;
 * failed: the provider said its last attempt failed, so it is owed again;
 * completed: nothing left owed. The date a venue gives is its own policy:
 * it does not shorten what consumer law or the payment provider require.
 */
export type RefundState = "owed" | "overdue" | "requested" | "processing" | "failed" | "completed";

export interface RefundStatus {
  state: RefundState;
  paymentId: number;
  /** The bookings it paid for: a refund is shown with each. */
  bookingIds: number[];
  paid: number;
  owed: number;
  refunded: number;
  /** Straight back through the gateway, as credit, or by the venue's staff by hand. */
  how: OnlineRefunds;
  /** While anything is owed. */
  clock: RefundClock | null;
  /** When the last of it went back. */
  refundedAt: string | null;
  /** That day, YYYY-MM-DD, as the venue's calendar has it: what customers are told. */
  refundedOn: string | null;
}

/**
 * What a customer is told about refunds on these bookings: owed (and by
 * when, as the venue promises) or made (and when). Only payments with
 * something owed back; nothing about how staff made it beyond the date.
 */
export async function refundStatusFor(bookingIds: number[]): Promise<RefundStatus[]> {
  if (bookingIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.amount::float AS amount, p.refund_due::float AS refund_due, p.refunded::float AS refunded, p.refund_seen_at,
              v.refund_within_days, v.online_refunds, v.time_zone, v.lat, v.lng,
              (SELECT MAX(r.created_at) FROM online_refunds r
                WHERE r.payment_id = p.id AND r.failed_at IS NULL AND COALESCE(r.provider_ref, '') NOT LIKE 'claim:%') AS refunded_at,
              COALESCE((SELECT STRING_AGG(pb2.booking_id::text, ',') FROM online_payment_bookings pb2 WHERE pb2.payment_id = p.id),
                       (SELECT l.booking_id::text FROM lesson_coach_changes l WHERE l.id = p.coach_change_id)) AS booking_ids,
              (SELECT CASE WHEN r.failed_at IS NOT NULL THEN 'failed' WHEN COALESCE(r.provider_ref, '') LIKE 'claim:%' THEN 'requested'
                           WHEN r.pending = 1 THEN 'processing' ELSE 'done' END
                 FROM online_refunds r WHERE r.payment_id = p.id ORDER BY r.id DESC LIMIT 1) AS last_attempt
         FROM online_payments p JOIN venues v ON v.id = p.venue_id
        WHERE p.status = 'paid' AND p.refund_due > 0
          AND (p.id IN (SELECT pb.payment_id FROM online_payment_bookings pb WHERE pb.booking_id IN (${bookingIds.map(() => "?").join(", ")}))
               OR p.coach_change_id IN (SELECT l.id FROM lesson_coach_changes l WHERE l.booking_id IN (${bookingIds.map(() => "?").join(", ")})))
        ORDER BY p.id`
    )
    .all(...bookingIds, ...bookingIds)) as {
    id: number;
    amount: number;
    refund_due: number;
    refunded: number;
    refund_seen_at: string | null;
    refund_within_days: number;
    online_refunds: OnlineRefunds;
    time_zone: string | null;
    lat: number | null;
    lng: number | null;
    refunded_at: string | null;
    booking_ids: string | null;
    last_attempt: "failed" | "requested" | "processing" | "done" | null;
  }[];
  return rows.map((r) => {
    const owed = Math.max(0, roundMoney(r.refund_due - r.refunded));
    const zone = venueZoneOf(r);
    const clock = owed > 0 ? refundClock(r.refund_seen_at, r.refund_within_days, new Date(), zone) : null;
    const refundedAt = owed > 0 ? null : r.refunded_at;
    const state: RefundState =
      r.last_attempt === "processing"
        ? "processing"
        : owed <= 0
          ? "completed"
          : r.last_attempt === "requested"
            ? "requested"
            : r.last_attempt === "failed"
              ? "failed"
              : clock?.overdue
                ? "overdue"
                : "owed";
    return {
      state,
      paymentId: r.id,
      bookingIds: (r.booking_ids ?? "").split(",").filter(Boolean).map(Number),
      paid: r.amount,
      owed,
      refunded: r.refunded,
      how: r.online_refunds,
      clock,
      refundedAt,
      refundedOn: refundedAt ? localDateOf(refundedAt, zone) : null,
    };
  });
}

/** One month of refunds made: how many by hand, how long they took, how many late. */
export interface RefundMonth {
  month: string;
  byHand: number;
  byHandAmount: number;
  /** Through the gateway's API, or as credit. */
  automatic: number;
  /** Days from owed to refunded, by hand, on average. */
  averageDays: number | null;
  /** By hand, later than the venue tells customers. */
  late: number;
}

export interface RefundWorkload {
  months: RefundMonth[];
  /** Owed now, and how many of those are past the date customers were told. */
  owed: number;
  overdue: number;
  oldestDays: number | null;
}

/**
 * The work refunds by hand make, month by month (a venue's, or with
 * `venueId` null every venue's, for the platform's owner): what decides
 * whether a gateway without a refund API is still worth its lower fees.
 */
export async function refundWorkload(venueId: number | null, months = 6, now = new Date()): Promise<RefundWorkload> {
  const db = getDb();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1)).toISOString().slice(0, 10);
  const where = venueId === null ? "" : "AND p.venue_id = ?";
  const args = venueId === null ? [] : [venueId];
  const made = (await db
    .prepare(
      `SELECT SUBSTR(r.created_at, 1, 7) AS month,
              COUNT(*) FILTER (WHERE r.provider_ref IS NULL)::int AS by_hand,
              COALESCE(SUM(r.amount) FILTER (WHERE r.provider_ref IS NULL), 0)::float AS by_hand_amount,
              COUNT(*) FILTER (WHERE r.provider_ref IS NOT NULL)::int AS automatic,
              AVG(EXTRACT(EPOCH FROM (r.created_at::timestamp - COALESCE(p.refund_seen_at, r.created_at)::timestamp)) / 86400.0)
                FILTER (WHERE r.provider_ref IS NULL)::float AS average_days,
              COUNT(*) FILTER (WHERE r.provider_ref IS NULL
                AND r.created_at::timestamp > COALESCE(p.refund_seen_at, r.created_at)::timestamp + make_interval(days => v.refund_within_days))::int AS late
         FROM online_refunds r JOIN online_payments p ON p.id = r.payment_id JOIN venues v ON v.id = p.venue_id
        WHERE r.created_at >= ? AND r.failed_at IS NULL AND COALESCE(r.provider_ref, '') NOT LIKE 'claim:%'
          AND p.purpose NOT IN ('invoice', 'pack') ${where}
        GROUP BY 1 ORDER BY 1`
    )
    .all(from, ...args)) as { month: string; by_hand: number; by_hand_amount: number; automatic: number; average_days: number | null; late: number }[];
  const owing = (await db
    .prepare(
      `SELECT p.refund_seen_at, v.refund_within_days FROM online_payments p JOIN venues v ON v.id = p.venue_id
        WHERE p.refund_due > p.refunded AND p.status = 'paid' AND p.purpose NOT IN ('invoice', 'pack') ${where}`
    )
    .all(...args)) as { refund_seen_at: string | null; refund_within_days: number }[];
  const clocks = owing.map((o) => refundClock(o.refund_seen_at, o.refund_within_days, now));
  return {
    months: made.map((m) => ({
      month: m.month,
      byHand: m.by_hand,
      byHandAmount: roundMoney(m.by_hand_amount),
      automatic: m.automatic,
      averageDays: m.average_days === null ? null : Math.round(m.average_days * 10) / 10,
      late: m.late,
    })),
    owed: clocks.length,
    overdue: clocks.filter((c) => c.overdue).length,
    oldestDays: clocks.length ? Math.max(...clocks.map((c) => c.days)) : null,
  };
}

/**
 * Owed back on what venues paid the platform (an invoice or a WhatsApp pack
 * paid twice, or after it was voided): the platform owner's to refund, from
 * the platform's own account.
 */
export async function platformRefundsOwed(): Promise<OnlinePayment[]> {
  const rows = (await getDb()
    .prepare("SELECT * FROM online_payments WHERE purpose IN ('invoice', 'pack') AND refund_due > refunded ORDER BY id")
    .all()) as PaymentRow[];
  return Promise.all(rows.map(toPayment));
}

/** A refund on its way: asked of the gateway with no answer yet, or accepted and still going through. */
export interface RefundInFlight {
  paymentId: number;
  billId: string;
  payerName: string | null;
  amount: number;
  since: string;
  /** Asked with no answer yet; accepted and going through; or accepted and then failed in the last 30 days (owed again). */
  state: "asked" | "processing" | "failed";
}

/** What staff cannot yet count as refunded or owed: a venue's, or (`null`) the platform's own. */
export async function refundsInFlight(venueId: number | null): Promise<RefundInFlight[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.bill_id, p.payer_name, r.amount::float AS amount, r.created_at, r.provider_ref, r.failed_at FROM online_refunds r
         JOIN online_payments p ON p.id = r.payment_id
        WHERE (r.provider_ref LIKE 'claim:%' OR r.pending = 1 OR r.failed_at > datetime('now', '-30 days'))
          AND ${venueId === null ? "p.purpose IN ('invoice', 'pack')" : "p.venue_id = ? AND p.purpose NOT IN ('invoice', 'pack')"}
        ORDER BY r.id`
    )
    .all(...(venueId === null ? [] : [venueId]))) as {
    id: number;
    bill_id: string;
    payer_name: string | null;
    amount: number;
    created_at: string;
    provider_ref: string;
    failed_at: string | null;
  }[];
  return rows.map((r) => ({
    paymentId: r.id,
    billId: r.bill_id,
    payerName: r.payer_name,
    amount: r.amount,
    since: r.failed_at ?? r.created_at,
    state: r.failed_at ? "failed" : r.provider_ref.startsWith("claim:") ? "asked" : "processing",
  }));
}

export type RefundDone =
  | { ok: true; payment: OnlinePayment; pending: boolean }
  /** `unknown`: sent, with no clear answer; it stays claimed and is asked again (settleRefundClaims). */
  | { ok: false; error: string; unknown?: boolean };

/** A payment with something owed back: a venue's own (by its id), or one made to the platform (`null`). */
async function owedRow(paymentId: number, venueId: number | null): Promise<PaymentRow | null> {
  const row = (await getDb()
    .prepare(
      venueId === null
        ? "SELECT * FROM online_payments WHERE id = ? AND purpose IN ('invoice', 'pack') AND refund_due > refunded"
        : `SELECT * FROM online_payments
            WHERE id = ? AND venue_id = ? AND purpose NOT IN ('invoice', 'pack') AND refund_due > refunded`
    )
    .get(...(venueId === null ? [paymentId] : [paymentId, venueId]))) as PaymentRow | undefined;
  return row ?? null;
}

/**
 * Write a refund down against its payment. Counted once: the same refund
 * reported again (a double click; the gateway answering a retry with the
 * refund it already made) finds its id already there and changes nothing.
 */
async function recordRefund(
  row: PaymentRow,
  amount: number,
  ref: string | null,
  pending: boolean,
  adminId: number | null,
  /** Whatever else the refund is, in the same transaction: credit it became. */
  also?: () => Promise<void>,
  /** What staff wrote down making it by hand: a transfer reference. */
  note: string | null = null,
  initiating = false
): Promise<boolean> {
  const db = getDb();
  return db.transaction(async () => {
    if (initiating && row.recruitment_checkout === 1) {
      await db.prepare("SELECT id FROM online_payments WHERE id = ? FOR UPDATE").get(row.id);
      if (await recruitmentRefundBlocked(row.id)) throw new Error("RECRUITMENT_DISPUTE_REVIEW");
    }
    const added = await db
      .prepare(
        `INSERT INTO online_refunds (payment_id, amount, provider_ref, pending, admin_id, note) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (provider_ref) DO NOTHING`
      )
      .run(row.id, amount, ref, pending ? 1 : 0, adminId, note);
    if (added.changes === 0) return false;
    const done = await db
      .prepare("UPDATE online_payments SET refunded = refunded + ? WHERE id = ? AND refunded + ? <= refund_due")
      .run(amount, row.id, amount);
    if (done.changes === 0) throw new Error("REFUND_RACE");
    await also?.();
    // Conversion excess or unapplied money was never a sale. Its deposit
    // receipt is credited by ordinary booking cancellation/adjustment rules.
    if (row.recruitment_checkout !== 1) await creditReceipt(`payment:${row.id}`, "receipt.why.refunded");
    return true;
  })();
}

const reread = async (id: number) =>
  toPayment((await getDb().prepare("SELECT * FROM online_payments WHERE id = ?").get(id)) as PaymentRow);

/** A refund claimed but refused, or abandoned: the amount is owed again. */
async function releaseClaim(paymentId: number, amount: number, claim: string): Promise<void> {
  const db = getDb();
  await db.transaction(async () => {
    const gone = await db.prepare("DELETE FROM online_refunds WHERE provider_ref = ?").run(claim);
    if (gone.changes > 0) await db.prepare("UPDATE online_payments SET refunded = refunded - ? WHERE id = ?").run(amount, paymentId);
  })();
}

/** A claimed refund the gateway made: the claim becomes its record, and the receipt is credited. */
async function finishClaim(paymentId: number, amount: number, claim: string, refundId: string, pending: boolean): Promise<void> {
  const db = getDb();
  await db.transaction(async () => {
    // Stripe answers a retry under the same key with the same refund: one row for it.
    if (await db.prepare("SELECT 1 FROM online_refunds WHERE provider_ref = ?").get(refundId)) {
      const gone = await db.prepare("DELETE FROM online_refunds WHERE provider_ref = ?").run(claim);
      if (gone.changes > 0) await db.prepare("UPDATE online_payments SET refunded = refunded - ? WHERE id = ?").run(amount, paymentId);
      return;
    }
    const kept = await db.prepare("UPDATE online_refunds SET provider_ref = ?, pending = ? WHERE provider_ref = ?").run(refundId, pending ? 1 : 0, claim);
    if (kept.changes === 0) return;
    const payment = await db.prepare("SELECT recruitment_checkout FROM online_payments WHERE id = ?").get(paymentId) as { recruitment_checkout: number } | undefined;
    if (payment?.recruitment_checkout !== 1) await creditReceipt(`payment:${paymentId}`, "receipt.why.refunded");
  })();
}

/**
 * Refunds claimed and never finished: the app stopped while the gateway was
 * being asked. Asked again under the same idempotency key, the gateway makes
 * the refund or hands back the one it already made; refused, the amount is
 * owed again. From the scheduler, for claims older than a few minutes.
 */
export async function settleRefundClaims(olderThanMinutes = 10): Promise<number> {
  const db = getDb();
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString().replace("T", " ").slice(0, 19);
  const claims = (await db
    .prepare(
      `SELECT r.payment_id, r.amount::float AS amount, r.provider_ref, p.provider, p.bill_id
         FROM online_refunds r JOIN online_payments p ON p.id = r.payment_id
        WHERE r.provider_ref LIKE 'claim:%' AND r.created_at < ?`
    )
    .all(cutoff)) as { payment_id: number; amount: number; provider_ref: string; provider: string; bill_id: string }[];
  let settled = 0;
  for (const c of claims) {
    // Do not re-send an ambiguous refund request while the same converted
    // payment is disputed. Incoming provider evidence still reconciles it.
    if (await recruitmentRefundBlocked(c.payment_id)) continue;
    const gateway = gatewayFor(c.provider);
    const account = gateway?.refund ? await accountForBill(c.provider, c.bill_id) : null;
    if (!gateway?.refund || !account) {
      await releaseClaim(c.payment_id, c.amount, c.provider_ref);
      settled++;
      continue;
    }
    const { code, minorUnits } = region().currency;
    const result = await gateway
      .refund(account, { billId: c.bill_id, amount: c.amount, currency: { code, minorUnits }, idempotencyKey: c.provider_ref.slice("claim:".length) })
      .catch(() => null);
    if (result === null || (!result.ok && result.unknown)) continue; // no answer again: asked next time
    if (result.ok) await finishClaim(c.payment_id, c.amount, c.provider_ref, result.refundId, result.pending);
    else await releaseClaim(c.payment_id, c.amount, c.provider_ref);
    settled++;
  }
  return settled;
}

/**
 * Refunds the gateway accepted and is still making: asked how each stands,
 * at most once an hour. Made, it is done. Failed (a closed card, say), the
 * money did not go back: it is owed again, the row stays as the record, and
 * staff see it under *Refunds on their way* and from the integrity check.
 * Not asked for again by itself, since the same card would refuse it again.
 */
export async function settlePendingRefunds(): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT r.id, r.payment_id, r.amount::float AS amount, r.provider_ref, p.provider, p.bill_id
         FROM online_refunds r JOIN online_payments p ON p.id = r.payment_id
        WHERE r.pending = 1 AND r.failed_at IS NULL AND r.provider_ref NOT LIKE 'claim:%'
          AND (r.checked_at IS NULL OR r.checked_at < datetime('now', '-60 minutes'))
        ORDER BY r.id LIMIT 50`
    )
    .all()) as { id: number; payment_id: number; amount: number; provider_ref: string; provider: string; bill_id: string }[];
  let changed = 0;
  for (const r of rows) {
    const gateway = gatewayFor(r.provider);
    const account = gateway?.refundStatus ? await accountForBill(r.provider, r.bill_id) : null;
    const status = gateway?.refundStatus && account ? await gateway.refundStatus(account, r.provider_ref).catch(() => "unknown" as const) : "unknown";
    if (status === "succeeded") {
      await db.prepare("UPDATE online_refunds SET pending = 0, checked_at = datetime('now') WHERE id = ? AND pending = 1").run(r.id);
      changed++;
    } else if (status === "failed") {
      const owedAgain = await db.transaction(async () => {
        const marked = await db
          .prepare("UPDATE online_refunds SET pending = 0, failed_at = datetime('now'), checked_at = datetime('now') WHERE id = ? AND failed_at IS NULL")
          .run(r.id);
        if (marked.changes === 0) return false;
        await db.prepare("UPDATE online_payments SET refunded = refunded - ? WHERE id = ?").run(r.amount, r.payment_id);
        return true;
      })();
      if (owedAgain) changed++;
    } else {
      await db.prepare("UPDATE online_refunds SET checked_at = datetime('now') WHERE id = ?").run(r.id);
    }
  }
  return changed;
}

/**
 * Money owed back on online payments, reconciled for every venue; refunded
 * through the gateway only where the venue refunds automatically. Two
 * separate things:
 *
 * - Reconciliation (all venues): each obligation is noted when first seen,
 *   with the venue's refund policy at that moment. Those that need staff —
 *   at a venue refunding by hand, through a gateway with no refund API,
 *   failed, or still owed after an automatic attempt — are put to the
 *   venue's staff in one message a day, and stay listed under Refunds owed
 *   until staff refund them (one click, or by hand and marked).
 * - Execution (automatic venues only): an obligation first seen while the
 *   venue refunded automatically, and still so, is asked of the gateway ten
 *   minutes after it was first seen (so a refund the cancelling request is
 *   still making is left to it), at most once a day, under the same
 *   idempotency key as any other refund of it. An obligation first seen
 *   while the venue refunded by hand is never refunded automatically, even
 *   if the venue switches later: its staff were handling it.
 *
 * Disputed payments and the platform's own are left to people. A refund
 * marked as made by hand leaves nothing owed, so nothing is refunded twice.
 * Returns how many were refunded automatically.
 */
export async function reconcileRefunds(): Promise<{ refunded: number; told: number }> {
  const db = getDb();
  // Money a gateway already gave back that nothing owed counts towards what is owed now, before anything is asked of it.
  const covered = (await db
    .prepare(
      `SELECT DISTINCT g.payment_id FROM gateway_refunds g JOIN online_payments p ON p.id = g.payment_id
        WHERE g.unasked_left > 0 AND p.refund_due > p.refunded LIMIT 50`
    )
    .all()) as { payment_id: number }[];
  for (const g of covered) await applyUnaskedRefunds(g.payment_id);
  const owed = `p.refund_due > p.refunded AND p.status = 'paid' AND p.venue_id IS NOT NULL
      AND p.purpose NOT IN ('invoice', 'pack')
      AND NOT EXISTS (SELECT 1 FROM online_refunds r WHERE r.payment_id = p.id AND r.provider_ref LIKE 'claim:%')
      AND NOT EXISTS (SELECT 1 FROM payment_disputes d WHERE d.payment_id = p.id AND COALESCE(d.outcome, '') <> 'won')`;
  // First sight, every venue: noted with the policy it was owed under.
  await db
    .prepare(
      `UPDATE online_payments p SET refund_seen_at = datetime('now'),
              refund_seen_policy = CASE WHEN EXISTS (SELECT 1 FROM venues v WHERE v.id = p.venue_id AND v.online_refunds = 'gateway') THEN 'auto' ELSE 'manual' END
        WHERE refund_seen_at IS NULL AND ${owed}`
    )
    .run();
  const due = (await db
    .prepare(
      `SELECT p.id, p.venue_id, p.provider FROM online_payments p
        WHERE ${owed} AND p.refund_seen_policy = 'auto'
          AND EXISTS (SELECT 1 FROM venues v WHERE v.id = p.venue_id AND v.online_refunds = 'gateway')
          AND NOT EXISTS (SELECT 1 FROM online_refunds r WHERE r.payment_id = p.id AND r.failed_at IS NOT NULL)
          AND p.refund_seen_at < datetime('now', '-10 minutes')
          AND (p.auto_refund_tried_at IS NULL OR p.auto_refund_tried_at < datetime('now', '-1 day'))
        ORDER BY p.id LIMIT 20`
    )
    .all()) as { id: number; venue_id: number; provider: string }[];
  let refunded = 0;
  for (const p of due) {
    if (!gatewayFor(p.provider)?.refund) continue;
    await db.prepare("UPDATE online_payments SET auto_refund_tried_at = datetime('now') WHERE id = ?").run(p.id);
    const done = await refundOnline(p.id, p.venue_id).catch(() => null);
    if (done?.ok) refunded++;
  }
  // What waits for staff, a day after it was first seen: a digest to each venue's staff, at most daily.
  const waiting = (await db
    .prepare(
      `SELECT p.venue_id, COUNT(*)::int AS n, SUM(p.refund_due - p.refunded)::float AS amount, MIN(p.refund_seen_at) AS oldest,
              COUNT(*) FILTER (WHERE p.refund_seen_at::timestamp + make_interval(days => (SELECT v.refund_within_days FROM venues v WHERE v.id = p.venue_id))
                               < datetime('now')::timestamp)::int AS overdue,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM online_refunds r WHERE r.payment_id = p.id AND r.failed_at IS NOT NULL))::int AS failed
         FROM online_payments p
        WHERE ${owed} AND p.refund_seen_at < datetime('now', '-1 day')
          AND NOT (p.refund_seen_policy = 'auto' AND p.auto_refund_tried_at IS NULL
                   AND EXISTS (SELECT 1 FROM venues v WHERE v.id = p.venue_id AND v.online_refunds = 'gateway'))
        GROUP BY p.venue_id`
    )
    .all()) as { venue_id: number; n: number; amount: number; oldest: string; failed: number; overdue: number }[];
  let told = 0;
  for (const w of waiting) {
    const claimed = await db
      .prepare("UPDATE venues SET refund_digest_at = datetime('now') WHERE id = ? AND (refund_digest_at IS NULL OR refund_digest_at < datetime('now', '-20 hours'))")
      .run(w.venue_id);
    if (claimed.changes === 0) continue;
    await tellVenueStaffEach(w.venue_id, (t) => ({
      subject: t.plural("r9d.refunds.s", w.n),
      body: staffSentences(
        t,
        t.plural("r9d.refunds.owed", w.n, { amount: money(roundMoney(w.amount).toFixed(2)), date: w.oldest.slice(0, 10) }),
        w.overdue > 0 && t.plural("r9d.refunds.overdue", w.overdue),
        w.failed > 0 && t("r9d.refunds.failed", { n: w.failed }),
        t("r9d.refunds.how", { owed: t("opay.owedTitle") })
      ),
    }));
    told++;
  }
  return { refunded, told };
}

/** The automatic part of `reconcileRefunds`, as the scheduler and tests have called it: how many were refunded. */
export async function settleOwedRefunds(): Promise<number> {
  return (await reconcileRefunds()).refunded;
}

/**
 * Staff have made the refund themselves — in the gateway's dashboard, by bank
 * transfer — (`venueId` null: the platform owner, for one paid to the
 * platform), with what they wrote down to find it again (`note`). What is
 * owed is re-read and settled in one transaction, so a second click, or two
 * people at once, records it once.
 */
export async function markRefunded(paymentId: number, venueId: number | null, adminId: number | null = null, note: string | null = null): Promise<RefundDone> {
  const owed = await owedRow(paymentId, venueId);
  if (!owed) return { ok: false, error: "Nothing is owed back on that payment." };
  if (owed.recruitment_checkout === 1 && await recruitmentRefundBlocked(owed.id)) return { ok: false, error: "This payment has a dispute awaiting reconciliation. Check the gateway before refunding." };
  // Money the gateway already gave back that nothing owed counts first (`applyUnaskedRefunds`).
  const row = (await applyUnaskedRefunds(owed.id)) > 0 ? await owedRow(paymentId, venueId) : owed;
  if (!row) return { ok: true, payment: await reread(paymentId), pending: false };
  const written = note?.trim().slice(0, 200) || null;
  try {
    await recordRefund(row, roundMoney(row.refund_due - row.refunded), null, false, adminId, undefined, written, true);
  } catch {
    return { ok: false, error: "Nothing is owed back on that payment." };
  }
  return { ok: true, payment: await reread(row.id), pending: false };
}

/**
 * Refund what is owed on a payment through the gateway it was paid through,
 * with the venue's own account: one click instead of a trip to the
 * gateway's dashboard. Only where the gateway has a refund API (Stripe).
 */
export async function refundOnline(paymentId: number, venueId: number | null, adminId: number | null = null): Promise<RefundDone> {
  const owed = await owedRow(paymentId, venueId);
  if (!owed) return { ok: false, error: "Nothing is owed back on that payment." };
  if (owed.recruitment_checkout === 1 && await recruitmentRefundBlocked(owed.id)) return { ok: false, error: "This payment has a dispute awaiting reconciliation. Check the gateway before refunding." };
  // Money the gateway already gave back that nothing owed counts first: the gateway is not asked for it twice.
  const row = (await applyUnaskedRefunds(owed.id)) > 0 ? await owedRow(paymentId, venueId) : owed;
  if (!row) return { ok: true, payment: await reread(paymentId), pending: false };
  const gateway = gatewayFor(row.provider);
  if (!gateway?.refund)
    return { ok: false, error: `${gateway?.name ?? row.provider} refunds are made in its own dashboard. Refund it there, then mark it refunded.` };
  const account = await accountForBill(row.provider, row.bill_id);
  if (!account)
    return { ok: false, error: `This was paid through ${gateway.name}, which this venue no longer has connected. Refund it there, then mark it refunded.` };
  const amount = roundMoney(row.refund_due - row.refunded);
  const { code, minorUnits } = region().currency;
  // What has been owed in all, so a retry of this refund is the same one
  // and a later one (another booking off the same payment) is new; and how
  // many the gateway accepted and then could not make, since a refund asked
  // for again after one failed is a new one too.
  const { failed } = (await getDb()
    .prepare("SELECT COUNT(*)::int AS failed FROM online_refunds WHERE payment_id = ? AND failed_at IS NOT NULL")
    .get(row.id)) as { failed: number };
  const idempotencyKey = `mysenam-refund-${row.id}-${Math.round(row.refund_due * 100)}${failed > 0 ? `-r${failed}` : ""}`;
  const claim = `claim:${idempotencyKey}`;
  const db = getDb();
  // Claimed before the gateway is asked: the amount counts as refunded, so a
  // hand mark or a second click meanwhile finds nothing owed and cannot send
  // it twice. Given back if the gateway refuses.
  const claimed = await db.transaction(async () => {
    if (row.recruitment_checkout === 1) {
      await db.prepare("SELECT id FROM online_payments WHERE id = ? FOR UPDATE").get(row.id);
      if (await recruitmentRefundBlocked(row.id)) return false;
    }
    const reserved = await db
      .prepare("UPDATE online_payments SET refunded = refunded + ? WHERE id = ? AND refunded + ? <= refund_due")
      .run(amount, row.id, amount);
    if (reserved.changes === 0) return false;
    const added = await db
      .prepare(
        `INSERT INTO online_refunds (payment_id, amount, provider_ref, pending, admin_id) VALUES (?, ?, ?, 1, ?)
         ON CONFLICT (provider_ref) DO NOTHING`
      )
      .run(row.id, amount, claim, adminId);
    if (added.changes === 0) throw new Error("CLAIMED");
    return true;
  })().catch(() => false);
  if (!claimed) return { ok: false, error: "That payment is being refunded, or was just marked refunded." };

  // Should the gateway throw, nobody knows what it did: the claim stays, and is asked again.
  const result = await gateway.refund(account, { billId: row.bill_id, amount, currency: { code, minorUnits }, idempotencyKey });
  // No clear answer: the claim stays, and the scheduler asks again under the same key (settleRefundClaims).
  if (!result.ok && result.unknown) return { ok: false, error: result.error, unknown: true };
  if (!result.ok) {
    await releaseClaim(row.id, amount, claim);
    return result;
  }
  await finishClaim(row.id, amount, claim, result.refundId, result.pending);
  return { ok: true, payment: await reread(row.id), pending: result.pending };
}

/**
 * How money paid online for a booking a customer cancelled went back, or is to; `counter`: a payment made at the counter, which the venue
 * will hand back there (lib/counter-refunds.ts `counterRefundLines`, ADR 0074), never said to have been returned.
 */
export interface CancelRefund {
  how: OnlineRefunds | "counter";
  amount: number;
  /** Through the gateway, and it has not finished yet. */
  pending?: boolean;
  /** By staff: the date the venue says it will be refunded by. */
  dueBy?: string;
}

/**
 * A customer has cancelled these bookings: what is now owed back on what
 * they paid online goes back as the venue chose (lib/cancel-policy.ts). Where
 * that cannot happen — a gateway with no refund API or that refuses, credit
 * for a booking made without an account — it stays owed for staff, as before.
 */
export async function refundCancelled(
  bookingIds: number[],
  /**
   * The venue called it off: the money goes back to the card where it can, not into credit the customer did not choose.
   * Shares paid by other players and by friends in a split go the same way (the venue's one policy for what it cancels).
   */
  opts: { byVenue?: boolean } = {}
): Promise<CancelRefund[]> {
  if (bookingIds.length === 0) return [];
  const marks = bookingIds.map(() => "?").join(",");
  const alsoShares = opts.byVenue
    ? `OR game_player_id IN (SELECT p.id FROM open_game_players p JOIN open_games g ON g.id = p.game_id WHERE g.booking_id IN (${marks}))
       OR split_id IN (SELECT id FROM booking_splits WHERE booking_id IN (${marks}))`
    : "";
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM online_payments
        WHERE (id IN (SELECT payment_id FROM online_payment_bookings WHERE booking_id IN (${marks}))
               -- A dearer coach's difference paid online for one of them (lib/lesson-coaches.ts coachChangesCancelled).
               OR coach_change_id IN (SELECT id FROM lesson_coach_changes WHERE booking_id IN (${marks}))
               ${alsoShares})
          AND venue_id IS NOT NULL AND purpose NOT IN ('invoice', 'pack') AND refund_due > refunded
        ORDER BY id`
    )
    .all(...bookingIds, ...bookingIds, ...(opts.byVenue ? [...bookingIds, ...bookingIds] : []))) as PaymentRow[];
  const done: CancelRefund[] = [];
  for (const row of rows) {
    const settled = await settleOwed(row, opts.byVenue === true, bookingIds);
    if (settled) done.push(...settled);
  }
  return done;
}

/**
 * The venue's one policy for what it cancels (a closed day, a rain-out, a court out of service, a class or a tournament
 * called off, a staff cancellation): what is owed back on these payments goes back through the gateway they were paid
 * through where that gateway has a refund API (one request, idempotent, claimed before it is asked), and otherwise stays
 * owed for staff, listed under refunds owed with the date it is due and settled by hand (`markRefunded`). Never credit the
 * customer did not choose. For payments that no booking carries (a tournament's entry fees).
 */
export async function refundOwedByVenue(paymentIds: number[]): Promise<CancelRefund[]> {
  if (paymentIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM online_payments
        WHERE id IN (${paymentIds.map(() => "?").join(",")}) AND venue_id IS NOT NULL AND purpose NOT IN ('invoice', 'pack') AND refund_due > refunded
        ORDER BY id`
    )
    .all(...paymentIds)) as PaymentRow[];
  const done: CancelRefund[] = [];
  for (const row of rows) {
    const settled = await settleOwed(row, true, []);
    if (settled) done.push(...settled);
  }
  return done;
}

/** One payment's owed money, as the venue's policy has it (see `refundCancelled`, `refundOwedByVenue`). */
async function settleOwed(row: PaymentRow, byVenue: boolean, bookingIds: number[]): Promise<CancelRefund[] | null> {
  const done: CancelRefund[] = [];
  // Hold outgoing refunds and credit while an unresolved dispute exists.
  // The refund remains visible as owed, not as having been sent.
  if (row.recruitment_checkout === 1 && await recruitmentRefundBlocked(row.id)) return null;
  // Money the gateway already gave back that nothing owed (refunded in its dashboard) counts first.
  const covered = await applyUnaskedRefunds(row.id);
  if (covered > 0) done.push({ how: "gateway", amount: covered });
  const amount = roundMoney(row.refund_due - row.refunded - covered);
  if (amount <= 0.005) return done;
  const venuePolicy = await cancelPolicy(row.venue_id!);
  // The venue's setting is for a customer's own cancellation. What the venue cancels is not the customer's doing: it goes
  // back to the card wherever the gateway can refund it (owner's decision of 29 October 2026), else it stays owed for staff.
  const onlineRefunds = byVenue ? "gateway" : venuePolicy.onlineRefunds;
  if (onlineRefunds === "gateway") {
    const sent = await refundOnline(row.id, row.venue_id!).catch(() => null);
    if (sent?.ok) {
      done.push({ how: "gateway", amount, ...(sent.pending ? { pending: true } : {}) });
      return done;
    }
    // Sent with no clear answer: it goes through when asked again, not by staff.
    if (sent && !sent.ok && sent.unknown) {
      done.push({ how: "gateway", amount, pending: true });
      return done;
    }
  } else if (onlineRefunds === "credit" && bookingIds.length > 0 && !(await owesForAnotherCancellation(row.id, bookingIds)) &&
             (await refundToCredit(row, bookingIds, amount))) {
    done.push({ how: "credit", amount });
    return done;
  }
  done.push({ how: "staff", amount, dueBy: refundClock(null, venuePolicy.refundWithinDays, new Date(), (await zoneSettings(row.venue_id!))?.zone).dueBy });
  return done;
}

/**
 * Whether a payment also carries another cancelled booking: what is owed on it is then not known to be this
 * cancellation's alone (the payment keeps one running total), and part may be owed for a cancellation by the venue,
 * which never becomes credit the customer did not choose. Such a payment's money goes back as it was paid instead.
 */
async function owesForAnotherCancellation(paymentId: number, bookingIds: number[]): Promise<boolean> {
  return !!(await getDb()
    .prepare(
      `SELECT 1 FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id
        WHERE pb.payment_id = ? AND b.status = 'cancelled' AND pb.booking_id NOT IN (${bookingIds.map(() => "?").join(",")}) LIMIT 1`
    )
    .get(paymentId, ...bookingIds));
}

/** What is owed on a payment, as stored credit at its venue for the account that booked. */
async function refundToCredit(row: PaymentRow, bookingIds: number[], amount: number): Promise<boolean> {
  const db = getDb();
  const booking = (await db
    .prepare(
      `SELECT b.id, b.code, b.user_id FROM bookings b
        WHERE (b.id IN (SELECT pb.booking_id FROM online_payment_bookings pb WHERE pb.payment_id = ?)
               OR b.id IN (SELECT l.booking_id FROM lesson_coach_changes l WHERE l.id = ?))
          AND b.id IN (${bookingIds.map(() => "?").join(",")}) AND b.user_id IS NOT NULL
        ORDER BY b.id LIMIT 1`
    )
    .get(row.id, row.coach_change_id ?? null, ...bookingIds)) as { id: number; code: string; user_id: number } | undefined;
  if (!booking) return false;
  try {
    // Keyed on what has been owed in all, like a gateway refund: the same cancellation twice is one credit.
    return await recordRefund(row, amount, `credit-${row.id}-${Math.round(row.refund_due * 100)}`, false, null, async () => {
      await db
        .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id) VALUES (?, ?, ?, ?, ?, ?)")
        // Into the same pot a top-up there would go: the venue's own, or the one spendable anywhere.
        .run(booking.user_id, amount, ...withPhrase(said("srv.wallet.refundAsCredit", { code: booking.code })), booking.id, creditScope() === "venue" ? row.venue_id : null);
    }, null, true);
  } catch {
    return false;
  }
}


// ------------------------------------------------------------ shares of open games

/**
 * A player in somebody else's open game paying their share to the venue
 * (lib/games.ts). Towards the host's booking: what the host then owes is the
 * rest. Not once the court is paid for in full (B113, the owner's decision of
 * 11 December 2026): the game takes no more shares, refused before any payment
 * is begun, and nobody is told to pay the host, since nothing moves between
 * players (ADR 0016). A share already paid follows the owed-back rule
 * (`settleShare`).
 */
export async function startSharePayment(user: { id: number; name: string; phone: string; email: string }, gameId: number, review: { version: unknown; confirmed: unknown }): Promise<StartResult> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT p.id AS player_id, p.status, p.paid_at, p.share_generation,
              COALESCE(p.share_payment_deadline <= now(), false) AS deadline_passed, g.share::float AS share, g.status AS game_status, b.id AS booking_id, b.code,
              b.status AS booking_status, b.payment_status, b.total_price::float AS total_price, b.shares_paid::float AS shares_paid,
              c.venue_id, c.name AS court_name, b.date, b.start_min, b.end_min
         FROM open_game_players p
         JOIN open_games g ON g.id = p.game_id
         JOIN bookings b ON b.id = g.booking_id
         JOIN courts c ON c.id = b.court_id
        WHERE g.id = ? AND p.user_id = ?`
    )
    .get(gameId, user.id)) as
    | {
        player_id: number;
        status: string;
        paid_at: string | null;
        share_generation: number;
        deadline_passed: boolean;
        share: number;
        game_status: string;
        booking_id: number;
        code: string;
        booking_status: string;
        payment_status: string;
        total_price: number;
        shares_paid: number;
        venue_id: number;
        court_name: string;
        date: string;
        start_min: number;
        end_min: number;
      }
    | undefined;
  if (!row || row.status !== "accepted") return { ok: false, error: "You are not in that game.", status: 404 };
  if (row.paid_at) return { ok: false, error: "Your share is paid already.", status: 409 };
  if (row.share <= 0) return { ok: false, error: "There is nothing to pay for this game.", status: 409 };
  if (row.booking_status !== "confirmed" || row.game_status === "cancelled") return { ok: false, error: "That game is off.", status: 409 };
  if (row.payment_status === "paid")
    return { ok: false, error: "The court is paid already, so this game takes no shares: you have nothing to pay for it.", code: "SHARE_COURT_PAID", status: 409 };
  // Settlement owes back a share larger than what is left on the court, so no page is opened for one: it would only be refunded.
  if (roundMoney(row.share) > roundMoney(row.total_price - row.shares_paid))
    return { ok: false, error: "Less than a share is left to pay on the court: pay the venue at the counter.", code: "SHARE_OVER_BALANCE", status: 409 };
  const venue = (await getVenue(row.venue_id))!;
  if (!isOpen(venue))
    return { ok: false, error: `${venue.name} is not taking payment online at the moment.`, status: 409 };
  const account = await venueAccount(row.venue_id);
  if (!account) return { ok: false, error: `${venue.name} does not take payment online. Pay at the venue.`, status: 409 };

  if (row.deadline_passed) return { ok: false, error: "Your payment deadline has passed.", status: 409 };
  // Every payment of a share records the player's consent to the terms they reviewed (the current refund
  // policy, never permission to impose a future penalty).
  const consent = await (await import("./game-share-cancellation-consent")).recordGameShareConsent(user.id, gameId, review.version, review.confirmed);
  if (!consent || consent.playerId !== row.player_id || consent.generation !== row.share_generation ||
      consent.bookingId !== row.booking_id || consent.venueId !== row.venue_id ||
      consent.share !== Number(row.share) || consent.date !== row.date ||
      consent.courtName !== row.court_name || consent.startHour !== hoursOf(row.start_min) || consent.endHour !== hoursOf(row.end_min))
    return { ok: false, error: "Review the current share payment and refund terms before paying.", code: "GAME_SHARE_CONSENT_REQUIRED", status: 409 };
  const consentId: number = consent.consentId;

  const reusable = (await db
    .prepare(
      `SELECT * FROM online_payments WHERE game_player_id = ? AND purpose = 'share' AND status = 'pending'
          AND game_share_generation = ? AND amount = ? AND created_at > datetime('now', '-1 day') ORDER BY id DESC LIMIT 1`
    )
    .get(row.player_id, row.share_generation, row.share)) as PaymentRow | undefined;
  if (reusable) {
    // Never relabel an issued page as consented to other terms. A page issued before consents were kept (none on
    // it) is for this generation and amount, so it is reused as issued.
    if (reusable.game_share_consent_id != null && reusable.game_share_consent_id !== consentId)
      return { ok: false, error: "An earlier payment link has different terms. Contact the venue before paying.", code: "GAME_SHARE_CHECKOUT_TERMS_CHANGED", status: 409 };
    return { ok: true, url: reusable.url, amount: row.share, reused: true };
  }

  let bill;
  try {
    bill = await openCheckout(account, {
      amount: row.share,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(user.phone),
      description: `${venue.name}: share of ${row.court_name}, ${row.date} ${formatHour(hoursOf(row.start_min))}-${formatHour(hoursOf(row.end_min))} (${row.code})`,
      redirectUrl: `${await venueBaseUrl(row.venue_id)}/payments/return`,
      reference: { label: "Booking", value: row.code },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await db
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, game_player_id, game_share_generation, game_share_consent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'share', ?, ?, ?)`
    )
    .run(account.provider, bill.id, bill.url, row.venue_id, row.share, user.name, user.phone, row.player_id, row.share_generation, consentId);
  return { ok: true, url: bill.url, amount: row.share, reused: false };
}

/**
 * A share arrived. Counted towards the booking if the player is still in and
 * the court still unpaid; owed back if not — they left, the game went, or the
 * host paid for the whole court meanwhile.
 */
async function settleShare(row: PaymentRow): Promise<void> {
  const db = getDb();
  const target = (await db
    .prepare(
      `SELECT p.id, p.status, p.paid_at, b.id AS booking_id, b.status AS booking_status, b.payment_status,
              COALESCE(p.share_payment_deadline <= now(), false) AS deadline_passed, g.status AS game_status, g.share::float AS current_share,
              b.total_price::float AS total_price, b.shares_paid::float AS shares_paid
         FROM open_game_players p JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
        WHERE p.id = ? AND p.share_generation = ?`
    )
    .get(row.game_player_id, row.game_share_generation ?? null)) as
    | { id: number; status: string; paid_at: string | null; booking_id: number; booking_status: string; payment_status: string; total_price: number; shares_paid: number; deadline_passed: boolean; game_status: string; current_share: number }
    | undefined;
  // Different checkout pages can settle for the same player. The surrounding serializable transaction
  // ensures only one can count, even when their callbacks arrive together. Never apply a share larger
  // than the remaining court balance (including deposits and other counted payments). Money arriving
  // after the place's payment deadline is owed back, as is money for a game the host called off, or for a
  // share the host has since changed (an older page still open for the old amount).
  if (!target || target.status !== "accepted" || target.paid_at !== null || target.deadline_passed || target.booking_status !== "confirmed" || target.payment_status === "paid" ||
      target.game_status === "cancelled" || roundMoney(Number(row.amount)) !== roundMoney(target.current_share) ||
      roundMoney(Number(row.amount)) <= 0 || roundMoney(Number(row.amount)) > roundMoney(target.total_price - target.shares_paid)) {
    await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(row.id);
    return;
  }
  await db.prepare("UPDATE open_game_players SET paid_at = datetime('now') WHERE id = ?").run(target.id);
  const sharesPaid = Math.round((target.shares_paid + Number(row.amount)) * 100) / 100;
  await db.prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(sharesPaid, target.booking_id);
  const court = (await db
    .prepare(
      `SELECT c.name, b.date, b.start_min, b.end_min, p.user_id FROM bookings b JOIN courts c ON c.id = b.court_id
         JOIN open_game_players p ON p.id = ? WHERE b.id = ?`
    )
    .get(target.id, target.booking_id)) as { name: string; date: string; start_min: number; end_min: number; user_id: number };
  await receiptPayment(row, {
    description: said("srv.line.gameShare", { court: court.name, date: court.date, from: clockValue(court.start_min), to: clockValue(court.end_min) }),
    userId: court.user_id,
    taxable: true,
  });
  // Shares alone covered the court: nothing is left for the host to pay.
  if (sharesPaid >= target.total_price)
    await db
      .prepare("UPDATE bookings SET payment_status = 'paid', paid_at = datetime('now'), paid_via = 'online' WHERE id = ?")
      .run(target.booking_id);
}

// ------------------------------------------------------------ shares of a split booking

/** A friend, through the booker's split link, paying one share to the venue (lib/splits.ts). No account needed. */
export async function startSplitPayment(
  token: string,
  payer: { name: unknown; phone: unknown; email?: unknown }
): Promise<StartResult> {
  const { splitByToken } = await import("./splits");
  const split = await splitByToken(token);
  if (!split) return { ok: false, error: "That link is not valid.", status: 404 };
  if (split.closed === "cancelled") return { ok: false, error: "That booking was cancelled.", status: 409 };
  if (split.closed === "withdrawn") return { ok: false, error: "That share is no longer asked for.", status: 409 };
  if (split.closed === "paid") return { ok: false, error: "That booking is paid in full: there is nothing left to pay here.", status: 409 };
  if (split.closed === "started") return { ok: false, error: "That booking has started, so its shares can no longer be paid online.", status: 409 };
  if (split.closed === "full") return { ok: false, error: "Every share is paid already.", status: 409 };
  const name = typeof payer.name === "string" ? payer.name.trim().slice(0, 80) : "";
  const phone = typeof payer.phone === "string" ? payer.phone.trim() : "";
  const email = typeof payer.email === "string" && payer.email.trim() ? payer.email.trim() : null;
  if (name.length < 2 || phone.length < 7) return { ok: false, error: "Give your name and phone number.", status: 400 };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email address does not look right.", status: 400 };
  const venue = (await getVenue(split.venueId))!;
  if (!isOpen(venue)) return { ok: false, error: `${venue.name} is not taking payment online at the moment.`, status: 409 };
  const account = await venueAccount(split.venueId);
  if (!account) return { ok: false, error: `${venue.name} does not take payment online.`, status: 409 };
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: split.share,
      name,
      email: email ?? undefined,
      mobile: toWhatsAppNumber(phone),
      description: `${venue.name}: share of ${split.courtName}, ${split.date} ${formatHour(split.startHour)}-${formatHour(split.endHour)} (${split.code})`,
      redirectUrl: `${await venueBaseUrl(split.venueId)}/payments/return`,
      reference: { label: "Booking", value: split.code },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, split_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'split', ?)`
    )
    .run(account.provider, bill.id, bill.url, split.venueId, split.share, name, phone, split.id);
  return { ok: true, url: bill.url, amount: split.share, reused: false };
}

// ------------------------------------------------------------ tournament entry fees

/** A player paying their tournament entry fee, online, to the venue running it. */
export async function startEntryPayment(
  user: { id: number; name: string; phone: string; email: string },
  tournamentId: number,
  /** One of the entries this account acts for (its own, or a participant's it made); its own when not given. */
  entryId?: number
): Promise<StartResult> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT e.id, e.status, e.paid_at, t.name, COALESCE(e.fee, t.entry_fee)::float AS fee, t.status AS t_status, t.venue_id, t.starts_on
         FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
        WHERE e.tournament_id = ? AND e.user_id = ? AND e.status <> 'withdrawn'
          AND ${entryId === undefined ? "e.participant_id IS NULL" : "e.id = ?"} ORDER BY e.id DESC LIMIT 1`
    )
    .get(...[tournamentId, user.id, ...(entryId === undefined ? [] : [entryId])])) as
    | { id: number; status: string; paid_at: string | null; name: string; fee: number; t_status: string; venue_id: number; starts_on: string }
    | undefined;
  if (!row) return { ok: false, error: "You have not entered.", status: 404 };
  if (row.status !== "entered") return { ok: false, error: "You are on the waiting list: pay once you are in.", status: 409 };
  if (row.paid_at) return { ok: false, error: "Your entry fee is paid already.", status: 409 };
  if (row.fee <= 0) return { ok: false, error: "There is no entry fee.", status: 409 };
  if (row.t_status === "cancelled" || row.t_status === "finished") return { ok: false, error: "That tournament is over.", status: 409 };
  // An event nobody drew takes no more fees once its first day has gone (ADR 0059): it can no longer be drawn into the days that have passed.
  if ((row.t_status === "open" || row.t_status === "closed") && todayISO((await zoneSettings(row.venue_id))?.zone) > row.starts_on)
    return { ok: false, error: "This tournament has not been drawn and its first day has passed: ask the venue.", status: 409 };
  const venue = (await getVenue(row.venue_id))!;
  if (!isOpen(venue)) return { ok: false, error: `${venue.name} is not taking payment online at the moment.`, status: 409 };
  const account = await venueAccount(row.venue_id);
  if (!account) return { ok: false, error: `${venue.name} does not take payment online. Pay at the venue.`, status: 409 };

  const reusable = (await db
    .prepare(
      `SELECT * FROM online_payments WHERE tournament_entry_id = ? AND purpose = 'entry' AND status = 'pending'
          AND created_at > datetime('now', '-1 day') ORDER BY id DESC LIMIT 1`
    )
    .get(row.id)) as PaymentRow | undefined;
  if (reusable) return { ok: true, url: reusable.url, amount: row.fee, reused: true };

  let bill;
  try {
    bill = await openCheckout(account, {
      amount: row.fee,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(user.phone),
      description: `${venue.name}: entry, ${row.name} (${row.starts_on})`,
      redirectUrl: `${await venueBaseUrl(row.venue_id)}/payments/return`,
      reference: { label: "Entry", value: `T${tournamentId}-${row.id}` },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await db
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, tournament_entry_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'entry', ?)`
    )
    .run(account.provider, bill.id, bill.url, row.venue_id, row.fee, user.name, user.phone, row.id);
  return { ok: true, url: bill.url, amount: row.fee, reused: false };
}

// ------------------------------------------------------------ a dearer coach's difference

/**
 * A customer paying online the difference a paid lesson owes after a manager
 * gave it to a dearer coach and adjusted the price (lib/lesson-coaches.ts;
 * owner's decision of 28 October 2026). From the link in the email
 * (`token`, lib/lesson-coaches.ts coachPayToken) or the customer's booking
 * page (`code`, `phone` and the change's id, the phone proving it is theirs).
 * Exactly the amount owed on that change; the counter stays an option. Each
 * page is an attempt numbered on the change, counted open for
 * `COACH_PAGE_MINUTES` (Stripe closes its page then; Billplz cannot, and money
 * paid on it later still pays the difference if it is owed, and is owed back
 * otherwise). A page still open is sent back to rather than a second opened.
 */
export async function startCoachDifferencePayment(
  input: { token: unknown } | { code: unknown; phone: unknown; changeId: unknown }
): Promise<StartResult> {
  const coaches = await import("./lesson-coaches");
  const refused = (code: ErrorCode, status = 409, vars?: Record<string, string | number>): StartResult => ({
    ok: false,
    error: errorText(ENGLISH, code, vars),
    code,
    status,
    ...(vars ? { vars } : {}),
  });
  let changeId: number | null = null;
  if ("token" in input) changeId = coaches.changeOfPayToken(input.token);
  else if (typeof input.code === "string" && typeof input.phone === "string" && Number.isInteger(input.changeId)) {
    const booking = await findBooking(input.code, input.phone);
    if (!booking) return { ok: false, error: "Booking not found. Check the code and phone number.", status: 404 };
    const owns = await getDb().prepare("SELECT 1 FROM lesson_coach_changes WHERE id = ? AND booking_id = ?").get(input.changeId, booking.id);
    changeId = owns ? (input.changeId as number) : null;
  }
  if (changeId === null) return refused("LESSON_COACH_NOTHING_OWED", 404);
  const at = (await getDb()
    .prepare("SELECT c.venue_id FROM lesson_coach_changes l JOIN bookings b ON b.id = l.booking_id JOIN courts c ON c.id = b.court_id WHERE l.id = ?")
    .get(changeId)) as { venue_id: number } | undefined;
  if (!at) return refused("LESSON_COACH_NOTHING_OWED", 404);
  const venue = await getVenue(at.venue_id);
  const account = venue && isOpen(venue) ? await venueAccount(at.venue_id) : null;
  if (!venue || !account) return refused("LESSON_COACH_PAY_OFFLINE", 409, { venue: venue?.name ?? "" });
  // Stripe closes its page when the attempt stops counting as open; Billplz cannot close one at a set time.
  const bounds = gatewayFor(account.provider)?.pageExpiry;
  const pageMinutes = bounds ? Math.min(bounds.maxMinutes, Math.max(bounds.minMinutes, coaches.COACH_PAGE_MINUTES)) : null;
  const held = await coaches.reserveCoachPage(changeId, pageMinutes ?? coaches.COACH_PAGE_MINUTES);
  if (!held.ok) return { ok: false, error: held.error, code: held.code as ErrorCode, ...(held.vars ? { vars: held.vars } : {}), status: 409 };
  if ("reuse" in held) {
    const amount = (await coaches.coachDifferences({ changeId }))[0]?.amount ?? 0;
    return { ok: true, url: held.reuse, amount, reused: true };
  }
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: held.amount,
      name: held.booking.name,
      email: held.booking.email,
      mobile: held.booking.phone ? toWhatsAppNumber(held.booking.phone) : null,
      description: `${venue.name}: coaching with ${held.toCoach} in place of ${held.fromCoach}, the difference (${held.booking.code})`,
      redirectUrl: `${await venueBaseUrl(at.venue_id)}/payments/return`,
      reference: { label: "Booking", value: held.booking.code },
      ...(pageMinutes !== null ? { expiresInMinutes: pageMinutes } : {}),
    });
  } catch (err) {
    await coaches.releaseCoachPage(changeId, held.attempt);
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, coach_change_id, coach_attempt)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'coach', ?, ?)`
    )
    .run(account.provider, bill.id, bill.url, at.venue_id, held.amount, held.booking.name, held.booking.phone, changeId, held.attempt);
  return { ok: true, url: bill.url, amount: held.amount, reused: false };
}

// ------------------------------------------------------------ extras added after booking

/**
 * A page for extras added to a booking after it was made, still owed (lib/addon-purchases.ts): exactly the purchase's
 * amount, on the venue's own gateway, where the venue takes payment online; refused otherwise (pay at the counter). A
 * page opened for it in the last half hour and not paid is sent back to. The purchase is paid when the gateway says
 * the money arrived (`claimAddonPurchase`), never because this was called; the counter can still take it.
 */
export async function startAddonPayment(purchaseId: number, payer: { email?: string | null } = {}): Promise<StartResult> {
  const refused = (code: ErrorCode, status = 409, vars?: Record<string, string | number>): StartResult => ({
    ok: false,
    error: errorText(ENGLISH, code, vars),
    code,
    status,
    ...(vars ? { vars } : {}),
  });
  const db = getDb();
  const p = (await db
    .prepare(
      `SELECT a.id, a.venue_id, a.amount::float AS amount, a.status, a.name, a.phone, b.code, b.status AS booking_status
         FROM addon_purchases a JOIN bookings b ON b.id = a.booking_id WHERE a.id = ?`
    )
    .get(purchaseId)) as
    | { id: number; venue_id: number; amount: number; status: string; name: string; phone: string | null; code: string; booking_status: string }
    | undefined;
  if (!p) return refused("XA_NOT_FOUND", 404);
  if (p.status !== "owed" || p.booking_status !== "confirmed" || Number(p.amount) <= 0) return refused("XA_NOTHING_OWED");
  const venue = await getVenue(p.venue_id);
  const account = venue && isOpen(venue) ? await venueAccount(p.venue_id) : null;
  if (!venue || !account) return refused("XA_PAY_OFFLINE", 409, { venue: venue?.name ?? "" });
  const reusable = (await db
    .prepare(
      `SELECT * FROM online_payments WHERE addon_purchase_id = ? AND purpose = 'addon' AND status = 'pending'
          AND amount = ? AND created_at > datetime('now', '-30 minutes') ORDER BY id DESC LIMIT 1`
    )
    .get(p.id, p.amount)) as PaymentRow | undefined;
  if (reusable) return { ok: true, url: reusable.url, amount: Number(p.amount), reused: true };
  const bounds = gatewayFor(account.provider)?.pageExpiry;
  const pageMinutes = bounds ? Math.min(bounds.maxMinutes, Math.max(bounds.minMinutes, 30)) : null;
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: Number(p.amount),
      name: p.name,
      email: payer.email ?? null,
      mobile: p.phone ? toWhatsAppNumber(p.phone) : null,
      description: `${venue.name}: extras added to ${p.code}`,
      redirectUrl: `${await venueBaseUrl(p.venue_id)}/payments/return`,
      reference: { label: "Booking", value: p.code },
      ...(pageMinutes !== null ? { expiresInMinutes: pageMinutes } : {}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await db
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, addon_purchase_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'addon', ?)`
    )
    .run(account.provider, bill.id, bill.url, p.venue_id, Number(p.amount), p.name, p.phone, p.id);
  return { ok: true, url: bill.url, amount: Number(p.amount), reused: false };
}

// ------------------------------------------------------------ credit top-ups

export const MIN_ONLINE_TOP_UP = 10;

/**
 * Whether credit can be bought online at this venue: where credit is the
 * venue's own (a marketplace), or on a single business's own copy. Never
 * where credit bought at one venue is spent at others on a marketplace —
 * that money would be the platform holding other venues' takings.
 */
export function onlineTopUpsAllowed(): boolean {
  return creditScope() === "venue" || !isMarketplace();
}

/** A customer buying credit online, into the venue's own account. */
export async function startTopUpPayment(
  user: { id: number; name: string; phone: string; email: string },
  venueId: number,
  amount: number
): Promise<StartResult> {
  if (!onlineTopUpsAllowed()) return { ok: false, error: "Credit is bought at the counter here.", status: 409 };
  if (!isAmount(amount, MIN_ONLINE_TOP_UP, MAX_TOP_UP))
    return { ok: false, error: `Top up ${money(MIN_ONLINE_TOP_UP)}–${MAX_TOP_UP}.`, status: 400 };
  const venue = await getVenue(venueId);
  const suspended = venue ? suspendedSale(venue) : null;
  if (suspended) return suspended;
  if (!venue || !isOpen(venue)) return { ok: false, error: "That venue is not taking payment online at the moment.", status: 409 };
  const account = await venueAccount(venueId);
  if (!account) return { ok: false, error: `${venue.name} does not take payment online. Top up at the counter.`, status: 409 };
  let bill;
  try {
    bill = await openCheckout(account, {
      amount,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(user.phone),
      description: `${venue.name}: credit top-up`,
      redirectUrl: `${await venueBaseUrl(venueId)}/payments/return`,
      reference: { label: "Top-up", value: `U${user.id}` },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, topup_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'topup', ?)`
    )
    .run(account.provider, bill.id, bill.url, venueId, amount, user.name, user.phone, user.id);
  return { ok: true, url: bill.url, amount, reused: false };
}

// ------------------------------------------------------------ gift vouchers

/**
 * Somebody buying a gift voucher online, into the venue's own account. Where
 * credit bought at one venue would be spent at others on a marketplace, as
 * with a top-up, only at the counter.
 */
export async function startVoucherPayment(input: VoucherInput): Promise<StartResult> {
  if (!onlineTopUpsAllowed()) return { ok: false, error: "Gift vouchers are sold at the counter here.", status: 409 };
  const venue = await getVenue(input.venueId);
  const suspended = venue ? suspendedSale(venue) : null;
  if (suspended) return suspended;
  if (!venue || !isOpen(venue)) return { ok: false, error: "That venue is not taking payment online at the moment.", status: 409 };
  const account = await venueAccount(input.venueId);
  if (!account) return { ok: false, error: `${venue.name} sells gift vouchers at the counter.`, status: 409 };
  if (!input.buyerEmail?.trim()) return { ok: false, error: "An email address to send the voucher to is needed.", status: 400 };
  const made = await pendingVoucher(input);
  if (!made.ok) return { ...made, status: 400 };
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: made.voucher.amount,
      name: made.voucher.buyerName,
      email: made.voucher.buyerEmail ?? "",
      mobile: made.voucher.buyerPhone ? toWhatsAppNumber(made.voucher.buyerPhone) : "",
      description: `${venue.name}: gift voucher`,
      redirectUrl: `${await venueBaseUrl(input.venueId)}/payments/return`,
      reference: { label: "Voucher", value: made.voucher.code },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, voucher_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'voucher', ?)`
    )
    .run(account.provider, bill.id, bill.url, input.venueId, made.voucher.amount, made.voucher.buyerName, made.voucher.buyerPhone, made.voucher.id);
  return { ok: true, url: bill.url, amount: made.voucher.amount, reused: false };
}

// ------------------------------------------------------------ memberships

const ENGLISH = translator("en");

/**
 * A venue the platform has taken off the marketplace (suspended, or held for an invoice): no pass, membership, credit or voucher is
 * sold there, online or at the counter, and the customer is told why rather than that the venue "does not take payment online" (ADR 0063).
 * Null for a live venue and for a draft, which the other refusals deal with.
 */
function suspendedSale(venue: { name: string; publishedAt: string | null; suspendedAt: string | null; closedAt?: string | null }): StartResult | null {
  // Closing for good: nothing new is sold there (ADR 0093), whether or not it is also suspended.
  const closing = closingRefusalFor(venue);
  if (closing) return { ...closing, status: 409 };
  if (venue.publishedAt === null || venue.suspendedAt === null) return null;
  return { ok: false, error: errorText(ENGLISH, "FX11_SUSPENDED", { venue: venue.name }), code: "FX11_SUSPENDED", vars: { venue: venue.name }, status: 409 };
}

/**
 * A customer joining, or renewing, on one of the venue's membership plans:
 * for themself, for somebody they look after (`participantId`), or a family
 * membership naming the dependants it covers (`covers`); who may be named is
 * lib/membership-purchases.ts. The purchase waits on the payment, and the
 * membership is made only once it is paid.
 */
export async function startMembershipPayment(
  user: { id: number; name: string; email: string },
  planId: number,
  /** Charge the plan's price again each period until stopped, where the venue's gateway can. */
  opts: { autoRenew?: boolean; participantId?: number | null; covers?: number[] } = {}
): Promise<StartResult> {
  const quoted = await purchaseTerms(user.id, { planId, participantId: opts.participantId ?? null, covers: opts.covers ?? [] });
  if (!quoted.ok)
    return { ok: false, error: quoted.error, code: quoted.code as ErrorCode, vars: quoted.vars, status: quoted.status === 404 ? 404 : 409 };
  const { plan, phone, startsOn, expiresOn, renewing, holder, covers } = quoted.terms;
  // A private venue's door is its list, which a fee does not put anyone on.
  if ((await accessSettings(plan.venueId)).access === "private")
    return { ok: false, error: errorText(ENGLISH, "JOIN_NO_PLAN"), code: "JOIN_NO_PLAN", status: 409 };
  const venue = await getVenue(plan.venueId);
  const suspended = venue ? suspendedSale(venue) : null;
  if (suspended) return suspended;
  const account = venue && isOpen(venue) ? await venueAccount(plan.venueId) : null;
  if (!venue || !account)
    return { ok: false, error: errorText(ENGLISH, "JOIN_OFFLINE"), code: "JOIN_OFFLINE", status: 409 };
  const autoRenew = opts.autoRenew === true;
  if (autoRenew && !gatewayFor(account.provider)?.subscriptions)
    return { ok: false, error: "This venue's payments cannot renew by themselves. Pay for one period instead.", status: 409 };
  // Held for the people it names while it is paid; the same purchase already open goes back to its page.
  const held = await holdPurchase(user.id, quoted.terms, autoRenew);
  if (!held.ok) return { ok: false, error: held.error, code: held.code as ErrorCode, vars: held.vars, status: 409 };
  if ("reuse" in held) return { ok: true, url: held.reuse, amount: plan.price, reused: true };
  // Whom it is for, on the page: the participant's or the family's names (never more about them).
  const whom = holder ? ` for ${holder.name}` : covers.length > 0 ? ` for ${[user.name, ...covers.map((c) => c.name)].join(", ")}` : "";
  // Where the gateway can close its page at a set time, it closes when the hold ends (or as soon after as the
  // gateway allows, the hold kept until then), so it cannot be paid once the hold has let go; where it cannot
  // (Billplz), the page stays payable and late money is settled as such (lib/membership-purchases.ts).
  const pageMinutes = membershipPageMinutes(gatewayFor(account.provider));
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: plan.price,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(phone),
      description: `${venue.name}: ${plan.name}${whom}, ${startsOn} to ${expiresOn}${renewing ? " (renewal)" : ""}`,
      redirectUrl: `${await venueBaseUrl(plan.venueId)}/payments/return`,
      reference: { label: "Membership", value: `U${user.id}` },
      ...(autoRenew ? { recurring: { months: plan.months } } : {}),
      ...(pageMinutes !== null ? { expiresInMinutes: pageMinutes } : {}),
    });
  } catch (err) {
    await releasePurchase(held.purchaseId, "checkout_failed");
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  const info = await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, member_user_id, membership_plan_id, auto_renew)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'membership', ?, ?, ?)`
    )
    .run(account.provider, bill.id, bill.url, plan.venueId, plan.price, user.name, phone, user.id, plan.id, autoRenew ? 1 : 0);
  await attachPayment(held.purchaseId, Number(info.lastInsertRowid), pageMinutes);
  return { ok: true, url: bill.url, amount: plan.price, reused: false };
}

/**
 * How long a membership's payment page should stay open on this gateway:
 * the purchase's hold, within what the gateway allows (Stripe: 30 minutes to
 * a day). Null where the gateway cannot close a page at a set time (Billplz).
 */
export function membershipPageMinutes(gateway: Pick<PaymentGateway, "pageExpiry"> | null | undefined): number | null {
  const bounds = gateway?.pageExpiry;
  if (!bounds) return null;
  return Math.min(bounds.maxMinutes, Math.max(bounds.minMinutes, HOLD_MINUTES));
}

/**
 * Staff cancelling a membership bought online and giving money back
 * (lib/membership-refunds.ts): what goes back is owed back on the payment
 * that bought it (`refund_due`), listed under *Refunds owed* and refunded the
 * usual way (through the gateway's refund API in one click where it has one,
 * which takes the amount, so a part goes back as a part; else in its
 * dashboard and marked done), once. All of it: the whole payment, as before.
 * Its unused months (`amount`): that much more, never past what it took.
 * Call it in the transaction that voids it. The amount owed back, or null
 * when no online payment made it.
 */
export async function oweBackMembership(membershipId: number, amount?: number): Promise<number | null> {
  if (amount !== undefined && !(amount > 0)) return null;
  const row = (await getDb()
    .prepare(
      `UPDATE online_payments SET refund_due = ${amount === undefined ? "amount" : "LEAST(amount, refund_due + ?)"}
        WHERE id = (SELECT id FROM online_payments WHERE membership_id = ? AND purpose = 'membership' AND status = 'paid' ORDER BY id LIMIT 1)
          AND refund_due < amount
        RETURNING (${amount === undefined ? "amount" : "refund_due"} - refunded)::float AS owed`
    )
    .get(...(amount === undefined ? [membershipId] : [roundMoney(amount), membershipId]))) as { owed: number } | undefined;
  return row ? Number(row.owed) : null;
}

/**
 * The membership a settled fee buys, its dates worked out now rather than
 * when the page was opened, so a renewal paid late still runs on from the
 * old one. Null when there is nothing it can buy any more.
 */
async function makePaidMembership(row: PaymentRow, paidAt: string | null): Promise<number | null> {
  // A plan retired while they paid still gives what they paid for; for whom its purchase
  // (or, renewing by itself, the membership it runs on from) names (lib/membership-purchases.ts).
  return membershipForPayment(
    { ...row, amount: roundMoney(row.amount) },
    paidVia("online", gatewayFor(row.provider)?.name) ?? undefined,
    paidAt
  );
}

// ------------------------------------------------------------ passes

/**
 * A customer buying one of the venue's passes sold online (lib/pass-purchases.ts;
 * docs/features/pricing.md#buying-a-pass-online): for their own bookings, or,
 * on a pass for one person's place, for somebody they look after. The pass is
 * issued only once the payment settles. The same purchase opened again while
 * its page is still open goes back to that page; one the gateway said failed
 * or expired (`page_closed_at`) is not offered again. The page closes when a
 * membership's would (`membershipPageMinutes`); where the gateway cannot close
 * it (Billplz), money that still comes in issues the pass.
 */
export async function startPassPayment(
  user: { id: number; name: string; email: string },
  venueId: number,
  request: PassPurchaseRequest
): Promise<StartResult> {
  const venue = await getVenue(venueId);
  const suspended = venue ? suspendedSale(venue) : null;
  if (suspended) return suspended;
  // Not from a draft (a test is never sold for real money), nor a venue off the marketplace (lib/listing.ts).
  const account = venue && isOpen(venue) ? await venueAccount(venueId) : null;
  if (!venue || !account) return { ok: false, error: "This venue does not sell passes online at the moment. Buy one at the counter.", code: "PSO_OFFLINE", status: 409 };
  if (!(await mayBuyAt(venueId, user.id))) return { ok: false, error: "That pass is not sold online here.", code: "PSO_NOT_SOLD", status: 404 };
  const quoted = await passPurchaseTerms(user.id, venueId, request);
  if (!quoted.ok) return { ok: false, error: quoted.error, code: quoted.code as `PSO_${string}`, vars: quoted.vars, status: quoted.status === 404 ? 404 : 409 };
  const { product, holder, phone, price } = quoted.terms;
  const holderKind = holder ? "participant" : "customer";
  // The same pass, for the same person, on a page still open: back to it, rather than a second page to pay twice.
  const open = (await getDb()
    .prepare(
      `SELECT url FROM online_payments
        WHERE purpose = 'pass' AND status = 'pending' AND pass_user_id = ? AND pass_product_id = ? AND pass_holder_kind = ?
          AND pass_participant_id IS NOT DISTINCT FROM ? AND page_closed_at IS NULL AND created_at > datetime('now', ?)
        ORDER BY id DESC LIMIT 1`
    )
    .get(user.id, product.id, holderKind, holder?.id ?? null, `-${HOLD_MINUTES} minutes`)) as { url: string } | undefined;
  if (open) return { ok: true, url: open.url, amount: price, reused: true };
  const pageMinutes = membershipPageMinutes(gatewayFor(account.provider));
  let bill;
  try {
    bill = await openCheckout(account, {
      amount: price,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(phone),
      // Whose it is, on the page: the participant's name only (never more about them).
      description: `${venue.name}: ${product.name}${holder ? ` for ${holder.name}` : ""}`,
      redirectUrl: `${await venueBaseUrl(venueId)}/payments/return`,
      reference: { label: "Pass", value: `U${user.id}` },
      ...(pageMinutes !== null ? { expiresInMinutes: pageMinutes } : {}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await getDb()
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, pass_product_id, pass_user_id, pass_holder_kind, pass_participant_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pass', ?, ?, ?, ?)`
    )
    .run(account.provider, bill.id, bill.url, venueId, price, user.name, phone, product.id, user.id, holderKind, holder?.id ?? null);
  return { ok: true, url: bill.url, amount: price, reused: false };
}

/**
 * A manager cancelling a pass bought online and handing back its unused part
 * (lib/store.ts `voidPass`, which writes the credit note for that much): the
 * same amount is owed back on the payment that bought it, listed under
 * *Refunds owed* and refunded the usual way (through the gateway's refund API
 * in one click where it has one, else in its dashboard and marked done),
 * once. Call it in the transaction that voids it. The amount owed back, or
 * null when no online payment bought it.
 */
export async function oweBackPass(passId: number, amount: number): Promise<number | null> {
  if (!(amount > 0)) return null;
  const row = (await getDb()
    .prepare(
      `UPDATE online_payments SET refund_due = LEAST(amount, refund_due + ?)
        WHERE pass_id = ? AND purpose = 'pass' AND status = 'paid' AND refund_due < amount
        RETURNING (refund_due - refunded)::float AS owed`
    )
    .get(roundMoney(amount), passId)) as { owed: number } | undefined;
  return row ? Number(row.owed) : null;
}

// ------------------------------------------------------------ league fees

/** A player paying this season's league fee, online, to the venue running it. */
export async function startLeaguePayment(
  user: { id: number; name: string; phone: string; email: string },
  leagueId: number,
  /** One of the league places this account acts for (its own, or a participant's it holds); its own when not given. */
  playerId?: number
): Promise<StartResult> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT lp.id, lp.paid_at, lp.withdrawn_at, s.number, l.name, l.fee::float AS fee, l.venue_id
         FROM league_places lp
         JOIN league_seasons s ON s.id = lp.season_id AND s.status = 'running'
         JOIN league_players p ON p.id = lp.player_id
         JOIN leagues l ON l.id = s.league_id
        WHERE l.id = ? AND p.user_id = ? AND p.status = 'active' AND ${playerId === undefined ? "p.participant_id IS NULL" : "p.id = ?"}`
    )
    .get(...[leagueId, user.id, ...(playerId === undefined ? [] : [playerId])])) as
    | { id: number; paid_at: string | null; withdrawn_at: string | null; number: number; name: string; fee: number; venue_id: number }
    | undefined;
  if (!row || row.withdrawn_at) return { ok: false, error: "You are not in a box this season.", status: 404 };
  if (row.paid_at) return { ok: false, error: "This season's fee is paid already.", status: 409 };
  if (row.fee <= 0) return { ok: false, error: "There is no fee.", status: 409 };
  const venue = (await getVenue(row.venue_id))!;
  if (!isOpen(venue)) return { ok: false, error: `${venue.name} is not taking payment online at the moment.`, status: 409 };
  const account = await venueAccount(row.venue_id);
  if (!account) return { ok: false, error: `${venue.name} does not take payment online. Pay at the venue.`, status: 409 };

  const reusable = (await db
    .prepare(
      `SELECT * FROM online_payments WHERE league_place_id = ? AND purpose = 'league' AND status = 'pending'
          AND created_at > datetime('now', '-1 day') ORDER BY id DESC LIMIT 1`
    )
    .get(row.id)) as PaymentRow | undefined;
  if (reusable) return { ok: true, url: reusable.url, amount: row.fee, reused: true };

  let bill;
  try {
    bill = await openCheckout(account, {
      amount: row.fee,
      name: user.name,
      email: user.email,
      mobile: toWhatsAppNumber(user.phone),
      description: `${venue.name}: ${row.name}, season ${row.number}`,
      redirectUrl: `${await venueBaseUrl(row.venue_id)}/payments/return`,
      reference: { label: "League", value: `L${leagueId}-${row.id}` },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The payment page could not be opened.", status: 502 };
  }
  await db
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose, league_place_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'league', ?)`
    )
    .run(account.provider, bill.id, bill.url, row.venue_id, row.fee, user.name, user.phone, row.id);
  return { ok: true, url: bill.url, amount: row.fee, reused: false };
}

// ------------------------------------------------------------ memberships that renew themselves

export interface Renewal {
  id: number;
  venueId: number;
  planId: number | null;
  /** When the membership its latest charge made runs out, and so when it charges again. */
  until: string | null;
}

/** Whose key checks word about this subscription: the venue's that sold it, at the same gateway. */
export async function accountForSubscription(provider: string, subscriptionId: string): Promise<GatewayAccount | null> {
  const sub = (await getDb()
    .prepare("SELECT venue_id, provider FROM membership_subscriptions WHERE subscription_id = ?")
    .get(subscriptionId)) as { venue_id: number; provider: string } | undefined;
  if (!sub || sub.provider !== provider) return null;
  const account = await accountRow(sub.venue_id);
  if (!account || account.provider !== provider) return null;
  return readAccount(account);
}

/**
 * The gateway charged a subscription again, or ended it. A charge is an
 * online payment of its own, settled like the first: the next membership,
 * run on from the last, and its receipt. Told twice, it counts once.
 */
export async function settleSubscription(provider: string, event: SubscriptionEvent): Promise<void> {
  const db = getDb();
  const sub = (await db
    .prepare("SELECT * FROM membership_subscriptions WHERE subscription_id = ? AND provider = ?")
    .get(event.subscriptionId, provider)) as
    | { id: number; venue_id: number; user_id: number | null; plan_id: number | null; status: string }
    | undefined;
  if (!sub) return;
  if (event.kind === "ended") {
    // Why, for the member (lib/membership-renewals.ts): its payments kept failing, or ended there for another reason.
    await db
      .prepare("UPDATE membership_subscriptions SET status = 'stopped', stopped_at = datetime('now'), stopped_why = ? WHERE id = ? AND status = 'active'")
      .run(event.failed ? "payment_failed" : "gateway", sub.id);
    return;
  }
  const user = sub.user_id
    ? ((await db.prepare("SELECT name FROM users WHERE id = ?").get(sub.user_id)) as { name: string } | undefined)
    : undefined;
  const amount = roundMoney(event.amountMinor / 10 ** region().currency.minorUnits);
  const added = await db
    .prepare(
      `INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, payer_name, payer_phone, purpose,
         member_user_id, membership_plan_id, auto_renew, subscription_id)
       VALUES (?, ?, '', ?, ?, ?, ?, 'membership', ?, ?, 1, ?) ON CONFLICT (bill_id) DO NOTHING`
    )
    .run(provider, event.chargeId, sub.venue_id, amount, user?.name ?? null, sub.user_id ? await accountPhone(sub.user_id) : null,
      sub.user_id, sub.plan_id, event.subscriptionId);
  if (added.changes === 0) return;
  await settleBill({ billId: event.chargeId, paid: true, paidAt: event.paidAt });
  const made = (await db.prepare("SELECT membership_id FROM online_payments WHERE bill_id = ?").get(event.chargeId)) as {
    membership_id: number | null;
  };
  if (made.membership_id !== null)
    await db.prepare("UPDATE membership_subscriptions SET membership_id = ?, resumed_at = NULL, next_billing_at = NULL WHERE id = ?").run(made.membership_id, sub.id);
}

/** Why a renewal was stopped here (migration 0406): the member, the venue, a charge that bought nothing, a dispute. */
type StoppedWhy = "member" | "venue" | "bought_nothing" | "disputed";

/** Stop a subscription at the gateway and here, saying why. Why it could not be, or null. */
async function stopSubscription(subscriptionId: string, stoppedWhy: StoppedWhy): Promise<string | null> {
  const db = getDb();
  const sub = (await db
    .prepare("SELECT id, provider, status FROM membership_subscriptions WHERE subscription_id = ?")
    .get(subscriptionId)) as { id: number; provider: string; status: string } | undefined;
  const provider = sub?.provider ?? ((await db.prepare("SELECT provider FROM online_payments WHERE subscription_id = ? LIMIT 1").get(subscriptionId)) as { provider: string } | undefined)?.provider;
  const gateway = provider ? gatewayFor(provider) : null;
  if (!gateway?.cancelSubscription) return "That subscription cannot be stopped from here.";
  const venue = (await db.prepare("SELECT venue_id FROM online_payments WHERE subscription_id = ? LIMIT 1").get(subscriptionId)) as
    | { venue_id: number }
    | undefined;
  const row = venue ? await accountRow(venue.venue_id) : null;
  if (!row || row.provider !== provider) return `The venue no longer has ${gateway.name} connected. Stop it in ${gateway.name}.`;
  const account = readAccount(row);
  if (!account) return `The venue's ${gateway.name} keys cannot be read on this install. Stop it in ${gateway.name}.`;
  const why = await gateway.cancelSubscription(account, subscriptionId);
  if (why) return why;
  if (sub)
    await db
      .prepare("UPDATE membership_subscriptions SET status = 'stopped', stopped_at = datetime('now'), stopped_why = ? WHERE id = ? AND status = 'active'")
      .run(stoppedWhy, sub.id);
  return null;
}

/**
 * A membership that renews by itself is charged by the gateway, not by this code, so the only way to keep it from being charged while its
 * venue is suspended (ADR 0063) is to pause the subscription there, and to carry it on when the venue is back. Each active subscription
 * is brought into line with its venue's state: venue suspended and not paused, pause it; venue open and paused, resume it. Safe to run as
 * often as wanted (the scheduler does, with the holds, and a suspension or lift does at once): `paused_at` records what the gateway
 * accepted, a refusal leaves the subscription as it was to be tried again, and the platform owner is alerted (once in a while, per venue).
 * While paused nothing is charged and nothing is billed afterwards for the time; the member's membership runs to its own end and the
 * next charge, once the venue is back, runs on from it as any renewal does (lib/membership-purchases.ts). A charge the gateway made
 * before the pause took hold is settled as ever: the member paid and has what they paid for. Not verified against the real gateway
 * (`INTEGRATION_VERIFICATION_REQUIRED`): tested against a fake only.
 */
export async function reconcileRenewalPauses(): Promise<{ paused: number; resumed: number; failed: number }> {
  const db = getDb();
  const out = { paused: 0, resumed: 0, failed: 0 };
  const rows = (await db
    .prepare(
      `SELECT s.id, s.venue_id, s.provider, s.subscription_id, s.membership_id, v.name AS venue_name, v.suspended_at
         FROM membership_subscriptions s JOIN venues v ON v.id = s.venue_id
        WHERE s.status = 'active'
          AND ((v.suspended_at IS NOT NULL AND s.paused_at IS NULL) OR (v.suspended_at IS NULL AND s.paused_at IS NOT NULL))
        ORDER BY s.id LIMIT 500`
    )
    .all()) as { id: number; venue_id: number; provider: string; subscription_id: string; membership_id: number | null; venue_name: string; suspended_at: string | null }[];
  const failures = new Map<string, { venue: string; venueId: number; pausing: boolean; why: string }>();
  for (const row of rows) {
    const pausing = row.suspended_at !== null;
    const gateway = gatewayFor(row.provider);
    const account = await accountRow(row.venue_id);
    const key = account && account.provider === row.provider ? readAccount(account) : null;
    let nextBillingAt: string | null = null;
    const why = !gateway?.pauseSubscription
      ? `${gateway?.name ?? row.provider} cannot pause a subscription from here.`
      : !key
        ? `The venue's ${gateway.name} keys cannot be used. Pause or resume the subscription in ${gateway.name}.`
        : await gateway.pauseSubscription(key, row.subscription_id, pausing, (at) => { nextBillingAt = at; });
    if (why) {
      out.failed++;
      failures.set(`${row.venue_id}:${pausing}`, { venue: row.venue_name, venueId: row.venue_id, pausing, why });
      continue;
    }
    await db
      .prepare(`UPDATE membership_subscriptions SET paused_at = ${pausing ? "datetime('now')" : "NULL"},
        resumed_at = CASE WHEN membership_id IS NOT DISTINCT FROM ? THEN ${pausing ? "NULL" : "datetime('now')"} ELSE resumed_at END,
        next_billing_at = CASE WHEN membership_id IS NOT DISTINCT FROM ? THEN ?::timestamptz ELSE next_billing_at END
        WHERE id = ? AND status = 'active'`)
      .run(row.membership_id, row.membership_id, pausing ? null : nextBillingAt, row.id);
    if (pausing) out.paused++;
    else out.resumed++;
  }
  if (failures.size > 0) {
    const { raiseAlert } = await import("./alerts");
    for (const f of failures.values())
      await raiseAlert(
        `renewal-${f.pausing ? "pause" : "resume"}:${f.venueId}`,
        said(f.pausing ? "srv.fx11.pause.alert" : "srv.fx11.resume.alert", { venue: f.venue }),
        f.why
      );
  }
  return out;
}

/** Whether a membership bought online at this venue can renew itself: its gateway has subscriptions. */
export async function renewsByItself(venueId: number): Promise<boolean> {
  const account = await venueAccount(venueId);
  return Boolean(account && gatewayFor(account.provider)?.subscriptions);
}

/** Every membership this customer bought at this venue that renews itself, with whom it is for (null: their own, or their family's). */
export async function renewalsFor(userId: number, venueId: number): Promise<(Renewal & { holderParticipantId: number | null; holderName: string | null })[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT s.id, s.venue_id, s.plan_id, m.expires_on, m.holder_participant_id, hp.display_name FROM membership_subscriptions s
         LEFT JOIN memberships m ON m.id = s.membership_id
         LEFT JOIN participants hp ON hp.id = m.holder_participant_id
        WHERE s.user_id = ? AND s.venue_id = ? AND s.status = 'active' ORDER BY s.id DESC`
    )
    .all(userId, venueId)) as { id: number; venue_id: number; plan_id: number | null; expires_on: string | null; holder_participant_id: number | null; display_name: string | null }[];
  return rows.map((r) => ({
    id: r.id,
    venueId: r.venue_id,
    planId: r.plan_id,
    until: r.expires_on,
    holderParticipantId: r.holder_participant_id,
    holderName: r.display_name,
  }));
}

/** A customer's membership at this venue that renews itself, if they have one. */
export async function renewalFor(userId: number, venueId: number): Promise<Renewal | null> {
  const row = (await getDb()
    .prepare(
      `SELECT s.id, s.venue_id, s.plan_id, m.expires_on FROM membership_subscriptions s
         LEFT JOIN memberships m ON m.id = s.membership_id
        WHERE s.user_id = ? AND s.venue_id = ? AND s.status = 'active' ORDER BY s.id DESC LIMIT 1`
    )
    .get(userId, venueId)) as { id: number; venue_id: number; plan_id: number | null; expires_on: string | null } | undefined;
  return row ? { id: row.id, venueId: row.venue_id, planId: row.plan_id, until: row.expires_on } : null;
}

/** The member stops renewing: the membership they have runs to its end, and nothing more is charged. */
export async function stopRenewal(userId: number, renewalId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = (await getDb()
    .prepare("SELECT subscription_id FROM membership_subscriptions WHERE id = ? AND user_id = ? AND status = 'active'")
    .get(renewalId, userId)) as { subscription_id: string } | undefined;
  if (!row) return { ok: false, error: "That membership is not renewing." };
  const why = await stopSubscription(row.subscription_id, "member");
  return why ? { ok: false, error: why } : { ok: true };
}

/** Staff cancel a membership: it stops renewing too. */
export async function stopRenewalOf(membershipId: number): Promise<string | null> {
  const row = (await getDb()
    .prepare("SELECT subscription_id FROM membership_subscriptions WHERE membership_id = ? AND status = 'active'")
    .get(membershipId)) as { subscription_id: string } | undefined;
  return row ? stopSubscription(row.subscription_id, "venue") : null;
}

// ------------------------------------------------------------ disputes (chargebacks)

/** Every venue's account at this gateway that can be read: to find whose signing key a report checks out under. */
export async function gatewayAccounts(provider: string): Promise<(GatewayAccount & { venueId: number })[]> {
  const rows = (await getDb().prepare("SELECT * FROM venue_payment_accounts WHERE provider = ?").all(provider)) as AccountRow[];
  return rows
    .map((row) => {
      const account = readAccount(row);
      return account ? { ...account, venueId: row.venue_id } : null;
    })
    .filter((a): a is GatewayAccount & { venueId: number } => a !== null);
}

export interface PaymentDispute {
  id: number;
  paymentId: number;
  providerDisputeId: string;
  amount: number;
  reason: string;
  status: string;
  dueBy: string | null;
  outcome: "won" | "lost" | null;
  openedAt: string;
  payerName: string | null;
  bookingCodes: string[];
  recruitmentReview?: boolean;
  recruitmentAmountVerified?: boolean;
  recruitmentReconciledAmount?: number;
  /** A review case: what a manager's reconciliation sends back, so a stale screen is refused (lib/recruitment-disputes.ts). */
  recruitmentReviewToken?: string;
  /** Most a manager may say the gateway took back on it, in all: the payment less what already went back otherwise. */
  recruitmentMaxLoss?: number;
  /** A manager's reconciliation of it, once. */
  recruitmentCleared?: { at: string; byName: string | null; outcome: "won" | "lost"; amount: number; note: string };
}

/** Paid to the platform rather than to a venue: a venue's monthly invoice, a WhatsApp pack. */
const PLATFORM_PURPOSES = ["invoice", "pack"];

/**
 * A dispute written down against its payment, once, and kept up to date as
 * it moves. Gateways repeat themselves, sometimes twice at once: whichever
 * copy writes the dispute down first says it opened, and whichever moves its
 * outcome acts on it. Each is one statement, inside the transaction that acts.
 */
async function noteDispute(
  paymentId: number,
  amount: number,
  event: DisputeEvent,
  lost: () => Promise<void> = async () => {}
): Promise<{ opened: boolean; decided: "won" | "lost" | null }> {
  const db = getDb();
  return withTransaction(async () => {
    const inserted = await db
      .prepare(
        `INSERT INTO payment_disputes (payment_id, provider_dispute_id, amount, reason, status, due_by)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (provider_dispute_id) DO NOTHING RETURNING id`
      )
      .get(paymentId, event.disputeId, amount, event.reason, event.status, event.dueBy);
    if (!inserted)
      await db
        .prepare(
          `UPDATE payment_disputes SET status = ?, due_by = COALESCE(?, due_by), updated_at = datetime('now')
            WHERE provider_dispute_id = ?`
        )
        .run(event.status, event.dueBy, event.disputeId);
    const moved = event.outcome
      ? await db
          .prepare(
            `UPDATE payment_disputes SET outcome = ?, updated_at = datetime('now')
              WHERE provider_dispute_id = ? AND outcome IS DISTINCT FROM ? RETURNING id`
          )
          .get(event.outcome, event.disputeId, event.outcome)
      : undefined;
    if (moved && event.outcome === "lost") await lost();
    return { opened: Boolean(inserted), decided: moved ? event.outcome : null };
  });
}

/**
 * A venue has disputed, with its bank, what it paid the platform: a monthly
 * invoice or a WhatsApp pack, paid through the platform's own gateway
 * account. Written down once, and the platform owners told by email when it
 * opens and when it is decided, since only they can answer it, in that
 * account's dashboard. Lost, what it paid for is owed again
 * (`platformDisputeLost`), and the owners decide whether to pursue it.
 */
export async function recordPlatformDispute(provider: string, billId: string, event: DisputeEvent): Promise<boolean> {
  const db = getDb();
  const payment = (await db.prepare("SELECT * FROM online_payments WHERE provider = ? AND bill_id = ?").get(provider, billId)) as
    | PaymentRow
    | undefined;
  if (!payment || !PLATFORM_PURPOSES.includes(payment.purpose)) return false;
  const amount = roundMoney(event.amountMinor / 10 ** region().currency.minorUnits);
  const { opened, decided } = await noteDispute(payment.id, amount, event);
  const venue = payment.venue_id === null ? null : await getVenue(payment.venue_id);
  const who = venue?.name ?? payment.payer_name ?? "A venue";
  const what = (t: StaffT) =>
    payment.purpose === "invoice" && payment.invoice_id !== null
      ? t("r9d.pdispute.what.invoice", { n: payment.invoice_id })
      : payment.purpose === "pack"
        ? t("r9d.pdispute.what.pack")
        : t("r9d.pdispute.what.payment");
  const gateway = gatewayFor(provider)?.name ?? provider;
  const sum = money(amount);
  if (opened)
    await tellOwnersEach((t) => ({
      subject: t("r9d.pdispute.s", { amount: sum }),
      body: [
        t("r9d.pdispute.b", { who, amount: sum, what: what(t), reason: event.reason.replace(/_/g, " ") }),
        event.dueBy ? t("r9d.pdispute.answerBy", { gateway, date: event.dueBy.slice(0, 10) }) : t("r9d.pdispute.answer", { gateway }),
        t("r9d.pdispute.nothing"),
      ].join("\n\n"),
    }));
  const reopened = decided === "lost" ? await platformDisputeLost(payment, amount) : null;
  if (decided && !opened)
    await tellOwnersEach((t) => ({
      subject: t(decided === "won" ? "r9d.pdispute.won.s" : "r9d.pdispute.lost.s", { amount: sum, who }),
      body:
        decided === "won"
          ? t("r9d.pdispute.won.b", { amount: sum, who, what: what(t) })
          : t("r9d.pdispute.lost.b", {
              who,
              amount: sum,
              what: what(t),
              after:
                reopened?.owed === "invoice"
                  ? t("r9d.pdispute.invoiceAgain", { due: reopened.due, place: t("bill.title") })
                  : reopened?.owed === "pack"
                    ? t("r9d.pdispute.packAgain", { n: reopened.messages })
                    : t("r9d.pdispute.stillPaid"),
            }),
    }));
  return true;
}

/**
 * The money a venue paid the platform went back through its bank: what it
 * paid for is owed again, so the books do not show as settled what was not.
 * An invoice is due again, in 14 days (the owners can void it if they let it
 * go); a WhatsApp pack is due again and its messages are taken back, those
 * already sent leaving the balance below nothing, so paying for it again does
 * not give them twice. Only the whole of it: a part disputed is the owners'
 * to settle by hand. Says what it did, for the owners' email.
 */
async function platformDisputeLost(
  payment: PaymentRow,
  amount: number
): Promise<{ owed: "invoice"; due: string } | { owed: "pack"; messages: number } | null> {
  if (amount < Number(payment.amount) - 0.005) return null;
  const db = getDb();
  return withTransaction(async () => {
    await db.prepare("UPDATE online_payments SET refunded = amount, refund_due = amount WHERE id = ?").run(payment.id);
    if (payment.purpose === "invoice" && payment.invoice_id !== null) {
      const due = addDays(todayISO(), 14);
      const done = await db
        .prepare("UPDATE venue_invoices SET status = 'due', paid_at = NULL, paid_via = NULL, due_on = ? WHERE id = ? AND status = 'paid'")
        .run(due, payment.invoice_id);
      return done.changes === 1 ? { owed: "invoice" as const, due } : null;
    }
    if (payment.purpose === "pack" && payment.pack_id != null) {
      const pack = (await db
        .prepare("UPDATE whatsapp_packs SET status = 'due', paid_at = NULL, paid_via = NULL WHERE id = ? AND status = 'paid' RETURNING venue_id, messages")
        .get(payment.pack_id)) as { venue_id: number; messages: number } | undefined;
      if (!pack) return null;
      await db
        .prepare("INSERT INTO whatsapp_credit (venue_id, delta, reason, pack_id) VALUES (?, ?, 'chargeback', ?)")
        .run(pack.venue_id, -pack.messages, payment.pack_id);
      return { owed: "pack" as const, messages: pack.messages };
    }
    return null;
  });
}

/**
 * A customer has disputed a payment with their bank. Written down against the
 * payment, once, and kept up to date as it moves. Opened: the venue's staff
 * are told by email, with the date to answer by, since only the venue can
 * answer it (in the gateway's dashboard). Lost: the money went back to the
 * customer, so the bookings it paid for are unpaid again and its receipt is
 * credited; staff collect at the counter or let them go. Won: nothing changes.
 */
export async function recordDispute(provider: string, billId: string, event: DisputeEvent): Promise<PaymentDispute | null> {
  const db = getDb();
  const payment = (await db.prepare("SELECT * FROM online_payments WHERE provider = ? AND bill_id = ?").get(provider, billId)) as
    | PaymentRow
    | undefined;
  if (!payment || payment.venue_id === null) return null;
  // What a venue paid the platform is the platform's to answer.
  if (PLATFORM_PURPOSES.includes(payment.purpose)) return null;
  const minor = region().currency.minorUnits;
  const converted = payment.recruitment_checkout === 1;
  const amount = converted && (!Number.isSafeInteger(event.amountMinor) || event.amountMinor <= 0 || event.amountMinor > 999999999999 || typeof event.currency !== "string" || event.currency.toUpperCase() !== region().currency.code)
    ? 0 : roundMoney(event.amountMinor / 10 ** minor);
  const tracked = converted ? await recordConvertedDispute(payment.id, event) : null;
  if (tracked && !tracked.found) return null;
  const { opened, decided } = tracked ?? await noteDispute(payment.id, amount, event, () => disputeLost(payment, amount));
  const venue = await getVenue(payment.venue_id);
  const name = (t: StaffT) => venue?.name ?? t("r9d.yourVenue");
  const gateway = gatewayFor(provider)?.name ?? provider;
  const sum = money(amount);
  const venueId = payment.venue_id;
  if (tracked?.reviewChanged) {
    await logSettlement(venueId, `Converted payment ${payment.id}: dispute ${event.disputeId} needs reconciliation; no automatic adjustment of ambiguous money or booking.`);
    await tellVenueStaffEach(venueId, (t) => ({ subject: t("r9d.dispute.review.s"), body: t("r9d.dispute.review.b", { bill: payment.bill_id }) }));
  } else if (opened)
    await tellVenueStaffEach(venueId, (t) => ({
      subject: t("r9d.dispute.s", { amount: sum }),
      body: [
        t("r9d.dispute.b", { who: payment.payer_name ?? t("r9d.dispute.aCustomer"), amount: sum, venue: name(t), reason: event.reason.replace(/_/g, " ") }),
        event.dueBy ? t("r9d.dispute.answerBy", { gateway, date: event.dueBy.slice(0, 10) }) : t("r9d.dispute.answer", { gateway }),
        t(converted ? "r9d.dispute.converted" : "r9d.dispute.ifLost"),
      ].join("\n\n"),
    }));
  if (decided && !opened && !tracked?.review)
    await tellVenueStaffEach(venueId, (t) => ({
      subject: t(decided === "won" ? "r9d.dispute.won.s" : "r9d.dispute.lost.s", { amount: sum }),
      body: decided === "won" ? t("r9d.dispute.won.b", { venue: name(t), amount: sum }) : converted ? t("r9d.dispute.convertedLost", { amount: sum }) : t("r9d.dispute.lost.b", { amount: sum }),
    }));
  return (await disputesFor(payment.venue_id)).find((d) => d.paymentId === payment.id && d.providerDisputeId === event.disputeId) ?? null;
}

/**
 * The money went back, all of it or the part disputed: what it paid for is
 * owed again for that much, and its receipt is credited for it.
 *
 * A booking it paid in full keeps its receipt as a document of its own, dated
 * when it was paid, so the sale stays in that period and the credit note
 * falls in this one; the booking is unpaid for what was taken back. A deposit,
 * or a part paid before a share was handed back, stops counting towards its
 * booking by as much.
 */
async function disputeLost(payment: PaymentRow, disputed: number): Promise<void> {
  const db = getDb();
  // The notification's initial read is outside noteDispute's transaction.
  // A withdrawal or refund may have changed the cumulative obligation since then.
  if (payment.purpose === "share") {
    const current = (await db.prepare("SELECT * FROM online_payments WHERE id = ? FOR UPDATE").get(payment.id)) as PaymentRow | undefined;
    if (!current) return;
    payment = current;
  }
  const paid = Number(payment.amount);
  const share = paid > 0 ? Math.min(1, disputed / paid) : 1;
  const credit = new Set<string>();
  const linked = (await db
    .prepare(
      `SELECT b.id, b.status, b.payment_status, b.paid_via, b.paid_at, pb.amount::float AS part
         FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = ?`
    )
    .all(payment.id)) as {
    id: number;
    status: string;
    payment_status: string;
    paid_via: string | null;
    paid_at: string | null;
    part: number | null;
  }[];
  for (const b of linked) {
    if (payment.deposit === 0 && b.payment_status === "paid" && b.paid_via === "online") {
      const source = `booking-paid:${b.id}:${payment.id}`;
      const receipt = await keepBookingReceipt(b.id, source, b.paid_at);
      const kept = receipt ? roundMoney(receipt.total * (1 - share)) : 0;
      if (receipt) credit.add(source);
      await db
        .prepare(
          `UPDATE bookings SET payment_status = 'unpaid', paid_via = NULL, paid_at = NULL,
                  shares_paid = shares_paid + ?, deposit_paid = deposit_paid + ? WHERE id = ?`
        )
        .run(kept, kept, b.id);
      continue;
    }
    const source = payment.deposit === 1 ? `payment:${payment.id}` : `booking-part:${b.id}:${payment.id}`;
    if (!(await documentFor(source))) continue;
    credit.add(source);
    const part = roundMoney(Number(b.part ?? 0) * share);
    // A link made before each booking's part was recorded: nothing to unpay it by.
    if (b.payment_status === "paid" && part <= 0) continue;
    if (b.payment_status === "paid") {
      // Called off since: what was owed back was settled then.
      if (b.status === "cancelled") continue;
      // Paid the rest online: that payment stands, on a receipt of its own
      // under its own key (so a later cancellation still owes it back,
      // lib/store.ts noteOnlineRefundDue); at the counter, with credit or with
      // a pass: the same, dated when it was paid. Either way the booking is
      // unpaid for the part that went back, which is owed again.
      const rest =
        b.paid_via === "online"
          ? ((await db
              .prepare(
                `SELECT p.id FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
                  WHERE pb.booking_id = ? AND p.id <> ? AND p.status = 'paid' AND p.deposit = 0 ORDER BY p.id DESC LIMIT 1`
              )
              .get(b.id, payment.id)) as { id: number } | undefined)
          : undefined;
      if (b.paid_via === "online" && !rest) continue;
      const kept = await keepBookingReceipt(b.id, `booking-paid:${b.id}:${rest?.id ?? payment.id}`, b.paid_at);
      await db
        .prepare(
          `UPDATE bookings SET payment_status = 'unpaid', paid_via = NULL, paid_at = NULL,
                  shares_paid = GREATEST(0, shares_paid - ?) + ?, deposit_paid = GREATEST(0, deposit_paid - ?) + ? WHERE id = ?`
        )
        .run(part, kept?.total ?? 0, part, kept?.total ?? 0, b.id);
      continue;
    }
    await db
      .prepare("UPDATE bookings SET shares_paid = GREATEST(0, shares_paid - ?), deposit_paid = GREATEST(0, deposit_paid - ?) WHERE id = ?")
      .run(part, part, b.id);
  }
  if (linked.length === 0) credit.add(`payment:${payment.id}`);
  for (const source of credit) await creditReceipt(source, "receipt.why.disputed", share);
  await takeBackWhatItBought(payment, roundMoney(paid * share));
  // The bank has given that much back: it is no longer owed, whatever happens to what it paid for.
  await db
    .prepare(
      `UPDATE online_payments SET refunded = LEAST(amount, refunded + ?),
              refund_due = GREATEST(refund_due, LEAST(amount, refunded + ?)) WHERE id = ?`
    )
    .run(disputed, disputed, payment.id);
}

/**
 * The money behind a payment went back to the cardholder through the bank:
 * what it bought is taken back too, as it would be for a refund, as far as
 * the money that went back. Credit already spent leaves the account below
 * nothing, settled by the next top-up or at the counter. A membership, a
 * tournament entry or a league place is not divisible, and goes on any loss.
 */
async function takeBackWhatItBought(payment: PaymentRow, amount: number): Promise<void> {
  const db = getDb();
  const whole = amount >= Number(payment.amount) - 0.005;
  const scope = creditScope() === "venue" ? payment.venue_id : null;
  const { unpayShare } = await import("./games");
  switch (payment.purpose) {
    case "topup":
      if (payment.topup_user_id)
        await db
          .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, venue_id) VALUES (?, ?, ?, ?, ?)")
          .run(payment.topup_user_id, -amount, ...withPhrase(said("srv.wallet.topUpChargedBack")), scope);
      break;
    case "voucher": {
      if (payment.voucher_id == null) break;
      // Not yet used: void, or worth less by what went back.
      if (!whole) {
        const cut = await db
          .prepare("UPDATE gift_vouchers SET amount = GREATEST(0, amount - ?) WHERE id = ? AND status = 'active' RETURNING id")
          .get(amount, payment.voucher_id);
        if (cut) break;
      }
      const voucher = (await db
        .prepare("UPDATE gift_vouchers SET status = 'void' WHERE id = ? AND status IN ('active', 'redeemed') RETURNING redeemed_by, status")
        .get(payment.voucher_id)) as { redeemed_by: number | null } | undefined;
      // Already turned into credit: that credit goes.
      if (voucher?.redeemed_by)
        await db
          .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, venue_id) VALUES (?, ?, ?, ?, ?)")
          .run(voucher.redeemed_by, -amount, ...withPhrase(said("srv.wallet.voucherChargedBack")), scope);
      break;
    }
    case "membership":
      if (payment.membership_id != null) {
        await db.prepare("UPDATE memberships SET status = 'void' WHERE id = ?").run(payment.membership_id);
        // Its receipt is the membership's own, not the payment's: credited for what went back, as a pass's is (M31).
        await creditReceipt(`membership:${payment.membership_id}`, "receipt.why.disputed", Number(payment.amount) > 0 ? Math.min(1, amount / Number(payment.amount)) : 1);
        // Revoked: the bookings from today on it no longer covers are flagged for staff, never cancelled (lib/membership-flags.ts).
        const { flagAfterMembershipLoss } = await import("./membership-flags");
        await flagAfterMembershipLoss(payment.membership_id, "revoked");
      }
      if (payment.subscription_id) await stopSubscription(payment.subscription_id, "disputed");
      break;
    case "pass":
      // A pass goes on any loss, as a membership does: its receipt is credited for what went back.
      if (payment.pass_id != null) {
        await db.prepare("UPDATE passes SET status = 'void' WHERE id = ?").run(payment.pass_id);
        await creditReceipt(`pass:${payment.pass_id}`, "receipt.why.disputed", Number(payment.amount) > 0 ? Math.min(1, amount / Number(payment.amount)) : 1);
      }
      break;
    case "share": {
      // A payment already owed back in full never counts towards the court (additional is then 0):
      // a dispute on it must not remove the player’s separate, valid paid share.
      // refund_due is the cumulative amount already removed from counted shares.
      // A bank return satisfies that obligation first. Only an increase in the
      // obligation can make the host owe more. refunded includes claimed refunds,
      // as elsewhere in this ledger; provider/claim overlap needs reconciliation.
      const paidCents = Math.max(0, Math.round(Number(payment.amount) * 100));
      const returnedCents = Math.min(paidCents, Math.max(0, Math.round(Number(payment.refunded) * 100)) + Math.max(0, Math.round(amount * 100)));
      const dueCents = Math.min(paidCents, Math.max(0, Math.round(Number(payment.refund_due) * 100)));
      const additional = Math.max(0, returnedCents - dueCents);
      if (additional === 0 || payment.status !== "paid") break;
      const place = (await db
        .prepare("SELECT g.booking_id FROM open_game_players p JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id WHERE p.id = ? AND p.paid_at IS NOT NULL AND b.status = 'confirmed' AND p.share_generation = COALESCE(?, p.share_generation)")
        .get(payment.game_player_id, payment.game_share_generation ?? null)) as { booking_id: number } | undefined;
      // Only a share that was actually counted has its sale receipt.
      if (!place || !(await documentFor(`payment:${payment.id}`))) break;
      if (returnedCents >= paidCents) await db.prepare("UPDATE open_game_players SET paid_at = NULL WHERE id = ?").run(payment.game_player_id);
      await unpayShare(place.booking_id, additional / 100);
      break;
    }
    case "split": {
      if (payment.split_id == null || Number(payment.refund_due) >= Number(payment.amount)) break;
      const split = (await db.prepare("SELECT booking_id FROM booking_splits WHERE id = ?").get(payment.split_id)) as
        | { booking_id: number }
        | undefined;
      if (split) await unpayShare(split.booking_id, amount);
      break;
    }
    case "entry":
      if (payment.tournament_entry_id != null)
        await db.prepare("UPDATE tournament_entries SET paid_at = NULL WHERE id = ?").run(payment.tournament_entry_id);
      break;
    case "league":
      if (payment.league_place_id != null)
        await db.prepare("UPDATE league_places SET paid_at = NULL WHERE id = ?").run(payment.league_place_id);
      break;
    case "coach": {
      // A dearer coach's difference this payment paid: its receipt credited for what went back, and owed again
      // (for the counter or another page) when it all went and the lesson stands.
      const paid = (await db
        .prepare("SELECT id FROM lesson_coach_changes WHERE owed_payment_id = ?")
        .get(payment.id)) as { id: number } | undefined;
      if (!paid) break;
      const { coachReceiptSources } = await import("./lesson-coaches");
      const receipt = (await coachReceiptSources(paid.id)).at(-1);
      if (receipt) await creditReceipt(receipt, "receipt.why.disputed", Number(payment.amount) > 0 ? Math.min(1, amount / Number(payment.amount)) : 1);
      if (whole)
        await db
          .prepare(
            `UPDATE lesson_coach_changes SET owed_paid_at = NULL, owed_paid_via = NULL, owed_payment_id = NULL
              WHERE id = ? AND EXISTS (SELECT 1 FROM bookings b WHERE b.id = lesson_coach_changes.booking_id AND b.status = 'confirmed')`
          )
          .run(paid.id);
      break;
    }
  }
}

/** A venue's disputes: those still open first, then the last few decided. */
export async function disputesFor(venueId: number): Promise<PaymentDispute[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT d.*, p.payer_name,
              (SELECT STRING_AGG(b.code, ', ') FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = p.id) AS codes,
              p.amount - p.refunded - (SELECT COALESCE(SUM(g.unasked_left), 0) FROM gateway_refunds g WHERE g.payment_id = p.id) AS max_loss
         FROM payment_disputes d JOIN online_payments p ON p.id = d.payment_id
        WHERE p.venue_id = ? AND p.purpose NOT IN ('invoice', 'pack')
        ORDER BY (d.recruitment_review_reason IS NOT NULL) DESC, (d.outcome IS NULL) DESC, d.id DESC LIMIT 50`
    )
    .all(venueId)) as {
    id: number;
    payment_id: number;
    provider_dispute_id: string;
    amount: number | string;
    reason: string;
    status: string;
    due_by: string | null;
    outcome: "won" | "lost" | null;
    opened_at: string;
    payer_name: string | null;
    codes: string | null;
    recruitment_amount_verified: boolean | null;
    recruitment_review_reason: string | null;
    recruitment_reconciled_amount: number | string;
    recruitment_reported_minor: number | string | null;
    recruitment_reported_currency: string | null;
    recruitment_review_version: number;
    updated_at: string;
    max_loss: number | string;
    recruitment_cleared_at: string | null;
    recruitment_cleared_by_name: string | null;
    recruitment_cleared_outcome: "won" | "lost" | null;
    recruitment_cleared_amount: number | string | null;
    recruitment_cleared_note: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    paymentId: r.payment_id,
    providerDisputeId: r.provider_dispute_id,
    amount: Number(r.amount),
    reason: r.reason,
    status: r.status,
    dueBy: r.due_by,
    outcome: r.outcome,
    openedAt: r.opened_at,
    payerName: r.payer_name,
    bookingCodes: r.codes ? r.codes.split(", ") : [],
    ...(r.recruitment_amount_verified !== null ? { recruitmentAmountVerified: r.recruitment_amount_verified, recruitmentReconciledAmount: Number(r.recruitment_reconciled_amount) } : {}),
    ...(r.recruitment_review_reason
      ? { recruitmentReview: true, recruitmentReviewToken: disputeReviewToken(r), recruitmentMaxLoss: roundMoney(Number(r.recruitment_reconciled_amount) + Math.max(0, Number(r.max_loss))) }
      : {}),
    ...(r.recruitment_cleared_at && r.recruitment_cleared_outcome
      ? { recruitmentCleared: { at: r.recruitment_cleared_at, byName: r.recruitment_cleared_by_name, outcome: r.recruitment_cleared_outcome,
          amount: Number(r.recruitment_cleared_amount ?? 0), note: r.recruitment_cleared_note ?? "" } }
      : {}),
  }));
}

// ------------------------------------------------------------ refunds made in the gateway's own dashboard

/** What became of one refund the gateway reported that MySenam had not asked for (`gateway_refunds`). */
export interface GatewayRefundSeen {
  refundId: string;
  amount: number;
  /** Linked to a refund staff had marked as made by hand, for the same amount. */
  matchedHand: number;
  /** Recorded as (part of) the refund owed back on the payment. */
  matchedOwed: number;
  /** Nothing owed it: staff are told, and it counts towards what is owed back on the payment later. */
  unasked: number;
}

/**
 * Refunds the gateway reports on one of the payments made through it
 * (Stripe's `charge.refunded` and `charge.refund.updated`) that MySenam did
 * not ask for: a venue's staff (or the platform owners) refunding in the
 * gateway's own dashboard.
 *
 * A refund MySenam made is left to the path that made it: it carries
 * MySenam's key (`ours`), or its id is already recorded, so it is never
 * counted twice. Anything else that has gone through is written down once by
 * the gateway's id, however often or at once it is reported, under the
 * payment's row lock, and matched: to a refund staff marked as made by hand
 * for that amount (the same money, now tied to the gateway's id); else to
 * what is owed back on the payment (recorded as that refund, made in the
 * gateway, so it is not asked for again); the rest is money nothing owed.
 *
 * Nothing else changes by itself: no booking or membership is cancelled,
 * unpaid or shortened, since only the venue knows what the refund was for.
 * Staff (or, for what a venue paid the platform, its owners) are told by
 * email, it is in the activity log, the integrity check raises it, and the
 * unasked part counts towards whatever is owed back on that payment later
 * (`applyUnaskedRefunds`), so the gateway is never asked to give the same
 * money back twice. A refund still pending is written down once it succeeds
 * (Stripe reports it again then); one that failed is not money back.
 */
export async function recordGatewayRefunds(provider: string, billId: string, event: RefundsEvent): Promise<GatewayRefundSeen[]> {
  const db = getDb();
  const payment = (await db.prepare("SELECT * FROM online_payments WHERE provider = ? AND bill_id = ?").get(provider, billId)) as PaymentRow | undefined;
  if (!payment || payment.status !== "paid") return [];
  const minor = region().currency.minorUnits;
  const seen: GatewayRefundSeen[] = [];
  for (const r of event.refunds) {
    if (r.ours || r.status !== "succeeded" || !(r.amountMinor > 0)) continue;
    const amount = roundMoney(r.amountMinor / 10 ** minor);
    const done = await withTransaction(async (): Promise<GatewayRefundSeen | null> => {
      const row = (await db
        .prepare("SELECT refund_due::float AS due, refunded::float AS refunded FROM online_payments WHERE id = ? FOR UPDATE")
        .get(payment.id)) as { due: number; refunded: number };
      // Made by MySenam under an id already recorded, or seen before.
      if (await db.prepare("SELECT 1 FROM online_refunds WHERE provider_ref = ?").get(r.id)) return null;
      if (await db.prepare("SELECT 1 FROM gateway_refunds WHERE provider_refund_id = ?").get(r.id)) return null;
      // Marked by hand for this amount and not yet tied to the gateway's id: the refund staff made there.
      const hand = (await db
        .prepare("SELECT id FROM online_refunds WHERE payment_id = ? AND provider_ref IS NULL AND failed_at IS NULL AND amount = ? ORDER BY id LIMIT 1")
        .get(payment.id, amount)) as { id: number } | undefined;
      const matchedHand = hand ? amount : 0;
      const owed = Math.max(0, roundMoney(Number(row.due) - Number(row.refunded)));
      const matchedOwed = hand ? 0 : Math.min(amount, owed);
      const unasked = roundMoney(amount - matchedHand - matchedOwed);
      await db
        .prepare(
          `INSERT INTO gateway_refunds (payment_id, provider, provider_refund_id, amount, matched_hand, matched_owed, unasked, unasked_left)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(payment.id, provider, r.id, amount, matchedHand, matchedOwed, unasked, unasked);
      if (hand) await db.prepare("UPDATE online_refunds SET provider_ref = ? WHERE id = ?").run(r.id, hand.id);
      // What was owed back, made in the gateway: recorded as that refund, its receipt credited as for any refund.
      if (matchedOwed > 0 && !(await recordRefund(payment, matchedOwed, r.id, false, null))) throw new Error("GATEWAY_REFUND_RACE");
      return { refundId: r.id, amount, matchedHand, matchedOwed, unasked };
    }).catch((err: unknown) => {
      // The same refund reported twice at once: the other report wrote it down.
      if (isUniqueViolation(err)) return null;
      throw err;
    });
    if (done) seen.push(done);
  }
  if (seen.length > 0) await tellOfGatewayRefunds(provider, payment, seen);
  return seen;
}

/** Staff (or the owners, for a payment to the platform) told of refunds made in the gateway, and the activity log. */
async function tellOfGatewayRefunds(provider: string, payment: PaymentRow, seen: GatewayRefundSeen[]): Promise<void> {
  const gateway = gatewayFor(provider)?.name ?? provider;
  const platform = PLATFORM_PURPOSES.includes(payment.purpose);
  const codes = (
    (await getDb()
      .prepare("SELECT b.code FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = ? ORDER BY b.id")
      .all(payment.id)) as { code: string }[]
  ).map((c) => c.code);
  const what = codes.length > 0 ? ` (${codes.join(", ")})` : "";
  const { logAction } = await import("./activity");
  for (const s of seen)
    await logAction(
      { id: null, name: gateway },
      {
        venueId: platform ? null : payment.venue_id,
        action: "payment.gateway_refund",
        bookingCode: codes[0] ?? null,
        detail: `${gateway} refunded ${money(s.amount)} on payment ${payment.bill_id}${what} in its own dashboard (${s.refundId}): ${[
          s.matchedHand > 0 ? "the refund marked as made by hand" : "",
          s.matchedOwed > 0 ? `${money(s.matchedOwed)} owed back, now refunded` : "",
          s.unasked > 0 ? `${money(s.unasked)} nothing here owed; bookings and memberships unchanged` : "",
        ]
          .filter(Boolean)
          .join("; ")}`,
      }
    );
  const unasked = roundMoney(seen.reduce((sum, s) => sum + s.unasked, 0));
  if (unasked <= 0) return;
  const write = (t: StaffT) => ({
    subject: t("r9d.gwRefund.s", { gateway, amount: money(unasked) }),
    body: [
      t("r9d.gwRefund.b", {
        amount: money(unasked),
        total: money(Number(payment.amount)),
        who: payment.payer_name ?? t("r9d.gwRefund.aCustomer"),
        codes: what,
        gateway,
      }),
      t("r9d.gwRefund.next", { gateway }),
    ].join("\n\n"),
  });
  if (platform) await tellOwnersEach(write);
  else if (payment.venue_id !== null) await tellVenueStaffEach(payment.venue_id, write);
}

/**
 * Money a gateway gave back that nothing owed (`gateway_refunds.unasked_left`)
 * counts towards what is owed back on that payment now: recorded as that
 * much refunded, made in the gateway, so it is never asked of the gateway
 * again. Under the payment's row lock; returns what it covered.
 */
export async function applyUnaskedRefunds(paymentId: number): Promise<number> {
  const db = getDb();
  if (!(await db.prepare("SELECT 1 FROM gateway_refunds WHERE payment_id = ? AND unasked_left > 0").get(paymentId))) return 0;
  return withTransaction(async () => {
    const row = (await db.prepare("SELECT * FROM online_payments WHERE id = ? FOR UPDATE").get(paymentId)) as PaymentRow;
    let owed = Math.max(0, roundMoney(Number(row.refund_due) - Number(row.refunded)));
    const unasked = (await db
      .prepare("SELECT id, provider_refund_id, unasked_left::float AS left FROM gateway_refunds WHERE payment_id = ? AND unasked_left > 0 ORDER BY id")
      .all(paymentId)) as { id: number; provider_refund_id: string; left: number }[];
    let applied = 0;
    for (const g of unasked) {
      if (owed <= 0.005) break;
      const take = Math.min(owed, Number(g.left));
      const after = roundMoney(Number(g.left) - take);
      // Its own record, keyed by the gateway's refund and what is left of it: the same part is never recorded twice.
      const recorded = await recordRefund(row, take, `${g.provider_refund_id}:${Math.round(after * 100)}`, false, null, async () => {
        await db.prepare("UPDATE gateway_refunds SET unasked_left = ? WHERE id = ?").run(after, g.id);
      });
      if (!recorded) continue;
      owed = roundMoney(owed - take);
      applied = roundMoney(applied + take);
    }
    return applied;
  });
}
