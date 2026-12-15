import { getDb } from "./db";
import { renewPath } from "./entitlements";
import { benefitsOf, planById, RENEW_WINDOW_DAYS } from "./membership-plans";
import { changeOutlook } from "./membership-renewal-notice";
import { suspendedOn } from "./membership-suspensions";
import type { MembershipBenefits } from "./types";
import { addDays, localDateOf, todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * Where each of an account's memberships stands on renewing (the owner's brief of 12 December 2026, item 13;
 * docs/features/pricing.md#where-a-renewal-stands). Worked out from what is already recorded, never stored: the term's
 * subscription at the gateway (`membership_subscriptions`, the term its latest charge made, and why it stopped:
 * migration 0406), a later term already bought, and the venue's plans. Nothing here changes a membership, a plan or a
 * charge: the account page shows it (components/MyMemberships.tsx) and the reminders say it (lib/standing-notices.ts).
 *
 * - `scheduled`: it renews by itself; the gateway charges `amount` (the plan's price: a plan's price cannot be edited)
 *   for a term from `on`, the day after it ends. `next` is what that term gives where the plan has changed since this
 *   term was sold; null where it has not. Changed benefits apply only after seven days' notice (ADR 0115), so with
 *   `next` comes `change`: `applies` (a notice of exactly these was sent in time, on `sentOn`), `pending` (there is still
 *   time to send one) or `kept` (the next term keeps this term's benefits: no notice in time).
 * - `paused`: it renews by itself, but the venue is suspended, so its renewal is paused at the gateway (ADR 0063).
 * - `due`: it renews by itself, it ended RENEWAL_LATE_DAYS or more ago, and no charge has made the next term. The gateway
 *   may still be trying the card; the member is not a member meanwhile.
 * - `failed`: the gateway ended its renewal because its payments kept failing.
 * - `stopped`: its renewal was stopped, by the member (`by: "you"`) or otherwise (the venue, a dispute, at the gateway).
 * - `manual`: it never renewed by itself, and is renewed by buying it again.
 * - `renewed`: a later term is already bought (by a charge, online or at the counter), starting `nextFrom`.
 *
 * `renew` (on `failed`, `stopped`, `manual`): the venue page's plans where the venue sells a plan online that fits
 * (lib/entitlements.ts `renewPath`), "" where it renews at the counter; `from` the day renewing online opens.
 * A term that has ended shows only while its renewal is `due` or `failed`, for RENEWAL_LOOKBACK_DAYS.
 */

/** A renewal charge this many days after its term ended without making the next term is not received. */
export const RENEWAL_LATE_DAYS = 2;
/** An ended term's renewal that was due or failed is shown for this many days after it ended. */
export const RENEWAL_LOOKBACK_DAYS = 30;

export type RenewalState =
  | { kind: "scheduled"; on: string; amount: number; next: MembershipBenefits | null; change?: { outlook: "applies" | "pending" | "kept"; sentOn: string | null } }
  | { kind: "paused" }
  | { kind: "billing_wait"; on: string | null }
  | { kind: "due"; endedOn: string }
  | { kind: "failed"; renew: string }
  | { kind: "stopped"; by: "you" | "other"; renew: string; from: string }
  | { kind: "manual"; renew: string; from: string }
  | { kind: "renewed"; nextFrom: string };

export interface RenewalStanding {
  membershipId: number;
  venueId: number;
  venueName: string;
  /** The venue's public phone, for the reminders' *ask the venue*. */
  venuePhone: string | null;
  userId: number;
  expiresOn: string;
  /** A participant's own membership: their name; null for the account holder's (or their family's). */
  holderName: string | null;
  state: RenewalState;
  /** For the reminders: sold under a week ago, suspended today, and when a stopped renewal stopped. */
  young: boolean;
  suspended: boolean;
  subscriptionId: number | null;
  stoppedRecently: boolean;
  /** The plan its subscription renews on, and the venue's time zone, for the record of a notice (migration 0505). */
  planId: number | null;
  zone: string;
}

interface Row {
  id: number;
  venue_id: number;
  venue: string;
  venue_phone: string | null;
  user_id: number;
  expires_on: string;
  price: number | string;
  tier_id: number | null;
  benefits: Partial<MembershipBenefits> | string | null;
  benefits_version: number | null;
  holder_participant_id: number | null;
  holder_name: string | null;
  sub_id: number | null;
  sub_status: string | null;
  sub_plan_id: number | null;
  paused_at: string | null;
  resumed_at: string | null;
  next_billing_at: string | Date | null;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
  stopped_why: string | null;
  next_from: string | null;
  young: boolean;
  suspended: boolean;
  stopped_recently: boolean | null;
}

/** The renewal of each of these memberships (see the top): `where` picks them, on `memberships m` and `venues v`. */
async function standings(where: string, args: unknown[], today: string): Promise<RenewalStanding[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.venue_id, v.name AS venue, v.phone AS venue_phone, m.user_id, m.expires_on, m.price, m.tier_id, m.benefits, m.benefits_version,
              m.holder_participant_id, hp.display_name AS holder_name,
              s.id AS sub_id, s.status AS sub_status, s.plan_id AS sub_plan_id, s.paused_at, s.stopped_why, s.resumed_at, s.next_billing_at, v.time_zone, v.lat, v.lng,
              -- A later term for the same holder, here or at a branch of the same business: already renewed.
              (SELECT MIN(n.starts_on) FROM memberships n
                 WHERE n.id <> m.id AND n.status = 'active' AND n.expires_on > m.expires_on
                   AND n.venue_id IN (SELECT id FROM venues b WHERE COALESCE(b.business_id, -b.id) = COALESCE(v.business_id, -v.id))
                   AND n.holder_kind = m.holder_kind AND COALESCE(n.holder_participant_id, 0) = COALESCE(m.holder_participant_id, 0)
                   AND phone_key(n.holder_phone) = phone_key(m.holder_phone)) AS next_from,
              (m.created_at > datetime('now', '-7 days')) AS young,
              ${suspendedOn("m")} AS suspended,
              (s.stopped_at IS NOT NULL AND s.stopped_at >= datetime('now', '-14 days')) AS stopped_recently
         FROM memberships m JOIN venues v ON v.id = m.venue_id
         LEFT JOIN participants hp ON hp.id = m.holder_participant_id
         LEFT JOIN LATERAL (SELECT * FROM membership_subscriptions x WHERE x.membership_id = m.id ORDER BY x.id DESC LIMIT 1) s ON TRUE
        WHERE m.status = 'active' AND m.user_id IS NOT NULL AND m.expires_on >= ? AND ${where}
        ORDER BY m.expires_on, m.id LIMIT 1000`
    )
    .all(today, today, addDays(today, -RENEWAL_LOOKBACK_DAYS), ...args)) as Row[];
  const out: RenewalStanding[] = [];
  for (const r of rows) {
    const state = await stateOf(r, today);
    if (!state) continue;
    out.push({
      membershipId: r.id,
      venueId: r.venue_id,
      venueName: r.venue,
      venuePhone: r.venue_phone || null,
      userId: r.user_id,
      expiresOn: r.expires_on,
      holderName: r.holder_participant_id !== null ? r.holder_name : null,
      state,
      young: Boolean(r.young),
      suspended: Boolean(r.suspended),
      subscriptionId: r.sub_id,
      stoppedRecently: Boolean(r.stopped_recently),
      planId: r.sub_plan_id,
      zone: venueZoneOf(r),
    });
  }
  return out;
}

async function stateOf(r: Row, today: string): Promise<RenewalState | null> {
  const ended = r.expires_on < today;
  if (r.next_from) return ended ? null : { kind: "renewed", nextFrom: r.next_from };
  if (r.sub_id !== null && r.sub_status === "active") {
    if (r.paused_at) return ended ? null : { kind: "paused" };
    const normalOn = addDays(r.expires_on, 1);
    const nextBilling = r.next_billing_at ? localDateOf(new Date(r.next_billing_at).toISOString(), venueZoneOf(r)) : null;
    // A paused collection skips invoices, not billing cycles. Do not call it
    // unpaid before the provider's next date, or when the date is unknown.
    if (r.resumed_at && (!nextBilling || (nextBilling > normalOn && today < nextBilling)))
      return { kind: "billing_wait", on: nextBilling };
    const lateOn = nextBilling && nextBilling > normalOn
      ? addDays(nextBilling, RENEWAL_LATE_DAYS)
      : addDays(r.expires_on, RENEWAL_LATE_DAYS);
    if (today >= lateOn) return { kind: "due", endedOn: r.expires_on };
    if (r.resumed_at && ended) return { kind: "billing_wait", on: nextBilling };
    // What the gateway charges, and what the next term takes: the plan as it is then (ADR 0071).
    const plan = r.sub_plan_id !== null ? await planById(r.sub_plan_id, { retired: true }) : null;
    const next = plan ? benefitsOf(plan) : null;
    const changed = plan !== null && next !== null && (r.tier_id !== plan.id || (r.benefits_version !== null && plan.version > r.benefits_version && !sameBenefits(r.benefits, next)));
    const on = nextBilling && nextBilling > normalOn ? nextBilling : normalOn;
    const amount = plan ? plan.price : Number(r.price);
    if (!changed) return { kind: "scheduled", on, amount, next: null };
    // Whether the change applies at this renewal: seven days' notice of exactly these benefits (ADR 0115).
    return { kind: "scheduled", on, amount, next, change: await changeOutlook(r.venue_id, r.id, r.expires_on, r.user_id, next, on, venueZoneOf(r)) };
  }
  const renew = await renewPath(r.venue_id, r.holder_participant_id !== null);
  if (r.sub_id !== null && r.stopped_why === "payment_failed") return { kind: "failed", renew };
  if (ended) return null;
  const from = addDays(r.expires_on, -RENEW_WINDOW_DAYS);
  if (r.sub_id !== null) return { kind: "stopped", by: r.stopped_why === "member" ? "you" : "other", renew, from };
  return { kind: "manual", renew, from };
}

/** Whether a term's snapshot gives what the plan gives now (a plan edited and edited back has a later version, and no change). */
function sameBenefits(snapshot: Row["benefits"], now: MembershipBenefits): boolean {
  const was = typeof snapshot === "string" ? (JSON.parse(snapshot) as Partial<MembershipBenefits>) : snapshot;
  if (!was) return true;
  const classes = (c: MembershipBenefits["classesIncluded"] | undefined) =>
    JSON.stringify(c && c.kind !== "none" ? { kind: c.kind, perMonth: c.perMonth ?? null, activities: [...(c.activities ?? [])].sort() } : { kind: "none" });
  return (
    (was.ratePercent ?? null) === now.ratePercent &&
    (was.aheadDays ?? null) === now.aheadDays &&
    (was.scope ?? "booking") === now.scope &&
    (was.admitsEntry === true) === now.admitsEntry &&
    (was.admitsEntry === true ? (was.admitsEntrySport ?? null) : null) === now.admitsEntrySport &&
    (was.extendOnSuspension === true) === now.extendOnSuspension &&
    classes(was.classesIncluded) === classes(now.classesIncluded)
  );
}

/** Where each of this account's memberships stands on renewing: running ones, and ended ones whose renewal is due or failed. */
export async function renewalsOf(userId: number, today = todayISO()): Promise<RenewalStanding[]> {
  return standings("m.user_id = ?", [userId], today);
}

/**
 * The same for every account, for the reminders: memberships ending within `days`, or ended within the look-back, at
 * venues neither suspended nor closed.
 */
export async function renewalsToTell(days: number, today = todayISO()): Promise<RenewalStanding[]> {
  return standings("m.expires_on <= ? AND v.suspended_at IS NULL AND v.closed_at IS NULL", [addDays(today, days)], today);
}
