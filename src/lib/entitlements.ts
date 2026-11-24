import { getDb } from "./db";
import { errorText, translator, type ErrorCode, type Phrase } from "./i18n";
import { pricedByQuantity, type MemberPricing } from "./pricing";
import { region, roundMoney } from "./region";
import type { BenefitScope, Court, Membership, Refusal } from "./types";

export type { BenefitScope };

/**
 * What a benefit applies to (ADR 0025; docs/features/pricing.md#what-a-benefit-applies-to).
 *
 * A pass, a concession, or a membership plan's benefits each say what one use
 * of them covers, in the models that already hold them (`passes.scope`,
 * `concessions.scope`, `membership_plans.scope`; migrations 0155–0156):
 *
 * - `booking`: the reservation as a whole, whoever is on it: a court pass, a
 *   promotion off the total, a venue's voucher, a member's price for the
 *   court. What every pass, concession and plan did before, and still does.
 * - `resource`: a resource hired whole, for its time (a package of court
 *   hours). Not for places on a facility sold one by one.
 * - `participant`: one person's place: theirs alone, on a booking priced by
 *   the place (a child's admission concession, an individual swim pass, a
 *   coaching pack for one person, a participant's own membership).
 * - `places`: every place the booking takes, each one using it (a pass that
 *   spends per person).
 *
 * The product or activity a benefit is good for is said apart, as it always
 * was: its sport, and a lesson pack's coach.
 *
 * Nothing here is a pricing engine of its own: prices are lib/pricing.ts,
 * bookings lib/store.ts. This module says which places a benefit may cover and
 * what one place's share of a booking is, and keeps the per-place redemptions
 * (`place_benefits`), whose database guard is what stops one being redeemed
 * twice.
 */

export const PASS_SCOPES: readonly BenefitScope[] = ["booking", "resource", "participant", "places"];
export const CONCESSION_SCOPES: readonly BenefitScope[] = ["booking", "participant"];
export const PLAN_SCOPES: readonly BenefitScope[] = ["booking", "participant"];

export function isScope(v: unknown, allowed: readonly BenefitScope[]): v is BenefitScope {
  return typeof v === "string" && (allowed as readonly string[]).includes(v);
}

const ENGLISH = translator("en");
export function refuse(code: ErrorCode, vars: Record<string, string | number> = {}): Refusal {
  return { ok: false, error: errorText(ENGLISH, code, vars), code, ...(Object.keys(vars).length > 0 ? { vars } : {}) };
}

/**
 * Is a booking of this sold by the place: each person a place, priced so
 * (players on a court priced per player, places on a shared facility not
 * priced flat)? A benefit for one person's place applies only there; on a
 * resource hired whole nothing is priced per person.
 */
export function soldByPlace(court: Pick<Court, "perPlayer" | "capacity" | "flatRate">): boolean {
  return pricedByQuantity(court);
}

/**
 * Does a booking here take places of a shared-capacity session (a gym floor,
 * a pool, a class), rather than reserve a resource? Membership eligibility is
 * then each person's own; reserving a court is the booker's privilege.
 */
export function takesPlaces(court: Pick<Court, "capacity">, classId?: number | null): boolean {
  return (classId ?? null) !== null || court.capacity > 1;
}

/** One place on a booking: its row, and who takes it. */
export interface BookingPlace {
  /** Its `booking_participants` row; null for the customer taking the booking alone. */
  placeId: number | null;
  customer: boolean;
  participantId: number | null;
  name: string | null;
}

/** The places a booking's people take: its rows, or the customer alone where it names nobody. */
export async function placesOf(bookingId: number): Promise<BookingPlace[]> {
  const rows = (await getDb()
    .prepare("SELECT id, takes_part_as, participant_id, name FROM booking_participants WHERE booking_id = ? ORDER BY id")
    .all(bookingId)) as { id: number; takes_part_as: "customer" | "participant"; participant_id: number | null; name: string | null }[];
  if (!rows.some((r) => r.takes_part_as === "participant")) {
    const own = rows.find((r) => r.takes_part_as === "customer");
    return [{ placeId: own?.id ?? null, customer: true, participantId: null, name: own?.name ?? null }];
  }
  return rows.map((r) => ({ placeId: r.id, customer: r.takes_part_as === "customer", participantId: r.participant_id, name: r.name }));
}

/** The place a person takes on a booking: the customer's (`null`), or a participant's. */
export async function placeFor(bookingId: number, participantId: number | null): Promise<BookingPlace | null> {
  return (await placesOf(bookingId)).find((p) => (participantId === null ? p.customer : p.participantId === participantId)) ?? null;
}

/** Whole sen (or cents): every share below is worked in them, so the parts always add up to the whole. */
const minor = () => 10 ** region().currency.minorUnits;
const toMinor = (amount: number) => Math.round(amount * minor());
const fromMinor = (units: number) => units / minor();

/**
 * `total` split into `parts` whole sen as evenly as it goes, the earlier
 * parts taking the odd sen: 10.00 in three is 3.34, 3.33, 3.33.
 */
export function splitEvenly(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const units = toMinor(total);
  const base = Math.floor(units / parts);
  const odd = units - base * parts;
  return Array.from({ length: parts }, (_, i) => fromMinor(base + (i < odd ? 1 : 0)));
}

/**
 * `total` shared in proportion to `weights`, in whole sen, by largest
 * remainder (on a tie the earlier part takes the sen): what each place
 * takes of a booking-wide discount. All weights nothing: shared evenly.
 */
export function splitInProportion(total: number, weights: number[]): number[] {
  const units = toMinor(total);
  const w = weights.map((x) => Math.max(0, toMinor(x)));
  const sum = w.reduce((s, x) => s + x, 0);
  if (sum === 0) return splitEvenly(total, weights.length);
  const exact = w.map((x) => (units * x) / sum);
  const out = exact.map((x) => Math.floor(x + 1e-9));
  let left = units - out.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => ({ i, rest: x - out[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out.map(fromMinor);
}

/**
 * One place's share of a booking priced by the place, part by part
 * (ADR 0025, changes of 27 October 2026): its share of the court time at
 * the public price (`gross`), what its own member price and concession took
 * off, its share of a booking-wide promo code, and what it costs now
 * (`net`). The one calculation behind a place's concession, a code's share
 * of each place, and what taking a place off the booking takes off.
 */
export interface PlaceShareLine {
  /** Its `booking_participants` row; null for the customer taking the booking alone; -1 for a place nobody is named on. */
  placeId: number | null;
  customer: boolean;
  participantId: number | null;
  name: string | null;
  gross: number;
  member: number;
  concession: number;
  promo: number;
  /** Whether its promo share is recorded for it (`promo_place_shares`), or its part of what is left. */
  promoRecorded: boolean;
  net: number;
}

/**
 * Each place on a booking, and what each costs: the court time as charged
 * (fees, a coach's fee and extras stay with the booking; places already taken
 * off while paid are left out) with what the places' own benefits and the
 * code took off added back is the court time at the public price, split
 * evenly between the places in whole sen (the earlier places taking the odd
 * sen); from each place's share come its own member price and concession,
 * then its share of the code: as recorded for a named place, or for places
 * nobody is named on (and bookings made before shares were recorded) an even
 * part of what is left. The nets add up to the court time as charged.
 * Named places come first, in the order they were put on the booking; the
 * places nobody is named on after them.
 */
export async function placeShares(bookingId: number): Promise<{ players: number; lines: PlaceShareLine[] }> {
  const db = getDb();
  const b = (await db
    .prepare(
      `SELECT b.total_price::float AS total, b.fee_amount::float AS fees, b.lights_fee::float AS lights, b.coach_fee::float AS coach, b.players,
              (SELECT COALESCE(SUM(w.price), 0)::float FROM place_withdrawals w WHERE w.booking_id = b.id AND w.paid) AS withdrawn,
              (SELECT COALESCE(SUM(w.promo_share), 0)::float FROM place_withdrawals w WHERE w.booking_id = b.id AND w.paid) AS withdrawn_promo,
              (SELECT COALESCE(SUM(a.quantity * a.unit_price), 0)::float FROM booking_addons a WHERE a.booking_id = b.id) AS extras,
              (SELECT COALESCE(SUM(u.discount), 0)::float FROM promo_uses u WHERE u.booking_id = b.id) AS promo
         FROM bookings b WHERE b.id = ?`
    )
    .get(bookingId)) as
    | { total: number; fees: number | null; lights: number | null; coach: number | null; players: number; withdrawn: number; withdrawn_promo: number; extras: number; promo: number }
    | undefined;
  if (!b) return { players: 0, lines: [] };
  const benefits = (await db
    .prepare("SELECT COALESCE(place_id, 0) AS place, kind, SUM(amount)::float AS amount FROM place_benefits WHERE booking_id = ? AND reversed_at IS NULL GROUP BY 1, 2")
    .all(bookingId)) as { place: number; kind: string; amount: number }[];
  const recorded = new Map(
    (
      (await db
        .prepare("SELECT place_id, amount::float AS amount FROM promo_place_shares WHERE booking_id = ? AND reversed_at IS NULL")
        .all(bookingId)) as { place_id: number; amount: number }[]
    ).map((r) => [Number(r.place_id), Number(r.amount)])
  );
  const places = await placesOf(bookingId);
  const players = Math.max(1, Number(b.players) || 1, places.length);
  const benefitsAll = benefits.reduce((s, r) => s + Number(r.amount), 0);
  // The code's discount on the places there now: a place taken off a paid booking took its share with it.
  const promo = roundMoney(Number(b.promo) - Number(b.withdrawn_promo));
  // The court's time alone: not its fees, its lights (never discounted: lib/pricing.ts), a coach's fee or extras.
  const court = Number(b.total) - Number(b.fees ?? 0) - Number(b.lights ?? 0) - Number(b.coach ?? 0) - Number(b.extras) - Number(b.withdrawn);
  const gross = splitEvenly(roundMoney(court + benefitsAll + promo), players);
  const own = (place: number | null, kind: string) =>
    place === -1 ? 0 : benefits.filter((r) => r.place === (place ?? 0) && r.kind === kind).reduce((s, r) => s + Number(r.amount), 0);
  const slots = [
    ...places.map((p) => ({ placeId: p.placeId, customer: p.customer, participantId: p.participantId, name: p.name })),
    ...Array.from({ length: players - places.length }, () => ({ placeId: -1 as number | null, customer: false, participantId: null, name: null })),
  ];
  const has = (placeId: number | null) => placeId !== null && placeId !== -1 && recorded.has(placeId);
  const rest = roundMoney(promo - [...recorded.values()].reduce((s, a) => s + a, 0));
  const unrecorded = slots.filter((s) => !has(s.placeId)).length;
  const restShares = splitEvenly(Math.max(0, rest), unrecorded);
  let k = 0;
  const lines = slots.map((s, i) => {
    const member = roundMoney(own(s.placeId, "membership"));
    const concession = roundMoney(own(s.placeId, "concession"));
    const share = has(s.placeId) ? recorded.get(s.placeId!)! : (restShares[k++] ?? 0);
    return {
      ...s,
      gross: gross[i],
      member,
      concession,
      promo: share,
      promoRecorded: has(s.placeId),
      net: roundMoney(Math.max(0, gross[i] - member - concession - share)),
    };
  });
  return { players, lines };
}

/**
 * One place's share of a booking priced by the place (`placeShares`): before
 * (`gross`) and after (`net`) what came off it. `placeId` -1: a place nobody
 * is named on (the last of them).
 */
export async function placeShare(bookingId: number, placeId: number | null): Promise<{ gross: number; net: number; players: number }> {
  const { players, lines } = await placeShares(bookingId);
  const line = placeId === -1 ? lines.filter((l) => l.placeId === -1).at(-1) : lines.find((l) => l.placeId === placeId);
  if (!line) return { gross: 0, net: 0, players };
  return { gross: line.gross, net: line.net, players };
}

/** A per-place benefit standing on a booking, for its screens and receipt. */
export interface PlaceBenefit {
  id: number;
  bookingId: number;
  placeId: number | null;
  participantId: number | null;
  kind: "concession" | "membership";
  concessionId: number | null;
  concessionName: string | null;
  concessionPreset: string | null;
  membershipId: number | null;
  amount: number;
  proofCheck: "due" | "seen" | "refused" | null;
  /** Who takes the place, as named on the booking. */
  name: string | null;
}

export async function placeBenefitsFor(bookingId: number, opts: { all?: boolean } = {}): Promise<PlaceBenefit[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT pb.id, pb.booking_id, pb.place_id, pb.participant_id, pb.kind, pb.concession_id, pb.concession_name, pb.concession_preset,
              pb.membership_id, pb.amount::float AS amount, pb.proof_check, bp.name
         FROM place_benefits pb LEFT JOIN booking_participants bp ON bp.id = pb.place_id
        WHERE pb.booking_id = ? ${opts.all ? "" : "AND pb.reversed_at IS NULL"} ORDER BY pb.id`
    )
    .all(bookingId)) as {
    id: number;
    booking_id: number;
    place_id: number | null;
    participant_id: number | null;
    kind: "concession" | "membership";
    concession_id: number | null;
    concession_name: string | null;
    concession_preset: string | null;
    membership_id: number | null;
    amount: number;
    proof_check: "due" | "seen" | "refused" | null;
    name: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    bookingId: r.booking_id,
    placeId: r.place_id,
    participantId: r.participant_id,
    kind: r.kind,
    concessionId: r.concession_id,
    concessionName: r.concession_name,
    concessionPreset: r.concession_preset,
    membershipId: r.membership_id,
    amount: Number(r.amount),
    proofCheck: r.proof_check,
    name: r.name,
  }));
}

/** Is it the database refusing a second live benefit of a kind for one place? */
export function isDuplicateRedemption(err: unknown): boolean {
  const e = err as { code?: string; message?: string; constraint?: string } | null;
  return !!e && e.code === "23505" && `${e.constraint ?? ""} ${e.message ?? ""}`.includes("uq_place_benefits_live");
}

/** Is it the database refusing a second spend for one place, or a second refund of one spend? */
export function isDuplicateSpend(err: unknown): boolean {
  const e = err as { code?: string; message?: string; constraint?: string } | null;
  return !!e && e.code === "23505" && /uq_pass_entries_(place_spend|settles)/.test(`${e.constraint ?? ""} ${e.message ?? ""}`);
}

// ------------------------------------------------------------ memberships by scope

/** Who is booking, where a number typed online must be the account's own to count (lib/store.ts `memberNumberTrusted`). */
export interface Booker {
  phone: string;
  userId?: number | null;
  by?: "customer" | "staff" | "api";
}

/**
 * The live membership that makes this person a member here on this date: the
 * customer's own (`participantId` null: held by their number, which online
 * must be the account's proved or linked one), or a participant's own or a
 * family membership naming them. Never somebody else's: a guardian's
 * membership does not cover a child it does not name, nor a child's the
 * guardian.
 */
export async function membershipOf(venueId: number, participantId: number | null, booker: Booker, date: string): Promise<Membership | null> {
  // Imported here, not at the top: lib/store.ts reads this module.
  const store = await import("./store");
  if (participantId !== null) return store.participantMembership(venueId, participantId, date);
  const m = await store.activeMembership(venueId, booker.phone, date);
  if (!m) return null;
  const trusted = await store.memberNumberTrusted(booker.phone, booker.by ? { userId: booker.userId ?? null, by: booker.by } : undefined);
  return trusted ? m : null;
}

/** A member's price, and for whom. */
export interface MemberPrices {
  /** A member's price for the booking as a whole: a member, or somebody a family membership covers, takes part (`booking` benefit). */
  booking: { level: MemberPricing; membershipId: number } | null;
  /** A member's price for members' own places only (`participant` benefit), on a booking priced by the place. */
  places: { participantId: number | null; level: MemberPricing; membershipId: number }[];
}

/**
 * Who on a booking pays a member's price, by the scope of each membership's
 * benefit (ADR 0025). Everybody taking part is asked: the customer where they
 * take a place, and each participant (their own membership, or a family one
 * naming them). A `booking` benefit prices the whole booking, as a member's
 * always did, so a member reserving a whole court pays the member's price
 * whoever else plays. A `participant` benefit prices only its members' own
 * places on a booking priced by the place; on a resource hired whole it
 * applies only where its member is the only one taking part. A booking made
 * only for people who are not members is at the public price, whoever's
 * number it is on.
 */
export async function memberPrices(input: {
  venueId: number;
  court: Pick<Court, "perPlayer" | "capacity" | "flatRate">;
  booker: Booker;
  participants: { id: number }[];
  customerTakesPart: boolean;
  date: string;
}): Promise<MemberPrices> {
  const persons: (number | null)[] = [...(input.customerTakesPart ? [null] : []), ...input.participants.map((p) => p.id)];
  const found: { participantId: number | null; m: Membership }[] = [];
  for (const person of persons) {
    const m = await membershipOf(input.venueId, person, input.booker, input.date);
    if (m) found.push({ participantId: person, m });
  }
  const level = (m: Membership): MemberPricing => m.ratePercent ?? true;
  const wide = found.find((f) => (f.m.scope ?? "booking") === "booking");
  if (wide) return { booking: { level: level(wide.m), membershipId: wide.m.id }, places: [] };
  if (found.length === 0) return { booking: null, places: [] };
  if (!soldByPlace(input.court))
    return persons.length === 1 ? { booking: { level: level(found[0].m), membershipId: found[0].m.id }, places: [] } : { booking: null, places: [] };
  return { booking: null, places: found.map((f) => ({ participantId: f.participantId, level: level(f.m), membershipId: f.m.id })) };
}

// ------------------------------------------------------------ membership validity on the day (the owner's decision of 27 October 2026)

/**
 * Why nobody's membership covers a person on a date here: one that would
 * have covered it was cancelled (by staff, or voided by a chargeback),
 * theirs ended before it (`until`), it is suspended on that date
 * (lib/membership-suspensions.ts: from `from`, until `until` or, null, until
 * reactivated), or there is none (including a family membership that no
 * longer names them).
 */
export type MemberLapse =
  | { kind: "ended"; until: string }
  | { kind: "cancelled" }
  | { kind: "suspended"; from: string; until: string | null }
  | { kind: "none" };

/** One person taking a place on a members' session, and whether a membership covers them on its date. */
export interface MemberCover {
  /** Their `booking_participants` row, where the booking names them. */
  placeId?: number | null;
  /** Null: the customer's own place. */
  participantId: number | null;
  name: string;
  date: string;
  covered: boolean;
  /** Why not, where not covered. */
  lapse?: MemberLapse;
}

/**
 * Is this person a member here on this date, by the rule for whose a
 * membership is (ADR 0025)? A participant: their own membership, or a family
 * one naming them. The customer's own place: their own membership by the
 * rule for who is booking (`membershipOf`: online, a number the account has
 * proved or is linked to), or a place on the venue's list then (lib/access.ts
 * `listedOn`). Never today's answer for another day: a membership ending
 * before the date does not cover it.
 */
export async function memberCover(
  venueId: number,
  who: { participantId: number | null; name: string; placeId?: number | null },
  booker: Booker | null,
  date: string
): Promise<MemberCover> {
  const base = { ...(who.placeId !== undefined ? { placeId: who.placeId } : {}), participantId: who.participantId, name: who.name, date };
  if (who.participantId === null) {
    if (!booker) return { ...base, covered: false, lapse: { kind: "none" } };
    if (await membershipOf(venueId, null, booker, date)) return { ...base, covered: true };
    const { accountPhone, listedOn } = await import("./access");
    // Online, the account's own number too, whatever number was typed on the booking (as lib/access.ts `eligible`).
    const own = booker.by === "customer" && booker.userId ? await accountPhone(booker.userId) : null;
    if (own && own !== booker.phone && (await membershipOf(venueId, null, { ...booker, phone: own }, date))) return { ...base, covered: true };
    if (await listedOn(venueId, booker, date)) return { ...base, covered: true };
    // Why not, said of the account's own membership online, else of the number's.
    return { ...base, covered: false, lapse: await lapseOf(venueId, null, own ? { ...booker, phone: own } : booker, date) };
  } else {
    const store = await import("./store");
    if (await store.participantMembership(venueId, who.participantId, date)) return { ...base, covered: true };
  }
  return { ...base, covered: false, lapse: await lapseOf(venueId, who.participantId, booker, date) };
}

/** Why no membership covers this person on this date (`MemberLapse`): from their memberships in this venue's business. */
async function lapseOf(venueId: number, participantId: number | null, booker: Booker | null, date: string): Promise<MemberLapse> {
  const { inSameBusiness } = await import("./branches");
  const whose =
    participantId !== null
      ? `(m.holder_participant_id = ? OR EXISTS (SELECT 1 FROM membership_participants mp WHERE mp.membership_id = m.id AND mp.participant_id = ?))`
      : `m.holder_kind = 'customer' AND phone_key(m.holder_phone) = phone_key(?)`;
  if (participantId === null && !booker?.phone) return { kind: "none" };
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.status, m.starts_on, m.expires_on FROM memberships m
        WHERE ${inSameBusiness("m.venue_id")} AND ${whose} AND m.starts_on <= ?`
    )
    .all(venueId, ...(participantId !== null ? [participantId, participantId] : [booker!.phone]), date)) as { id: number; status: string; starts_on: string; expires_on: string }[];
  // One that would cover the day but is suspended on it (lib/membership-suspensions.ts).
  const { suspensionOn } = await import("./membership-suspensions");
  for (const r of rows.filter((r) => r.status === "active" && r.expires_on >= date)) {
    const s = await suspensionOn(r.id, date);
    if (s) return { kind: "suspended", from: s.from, until: s.endsOn };
  }
  if (rows.some((r) => r.status === "void" && r.expires_on >= date)) return { kind: "cancelled" };
  const ended = rows.filter((r) => r.status === "active" && r.expires_on < date).map((r) => r.expires_on).sort();
  return ended.length > 0 ? { kind: "ended", until: ended[ended.length - 1] } : { kind: "none" };
}

/**
 * Where to renew or buy a membership that would cover this person: the
 * venue's page, at its plans, where it sells one online for them (the
 * account's own, or one for somebody it looks after or a family); "" where
 * it does not, and the venue renews it at the counter.
 */
export async function renewPath(venueId: number, forParticipant: boolean): Promise<string> {
  const { takesPaymentOnline } = await import("./payments");
  if (!(await takesPaymentOnline(venueId))) return "";
  const { listPlans } = await import("./membership-plans");
  const fits = (await listPlans(venueId)).some((p) => (forParticipant ? p.offeredFor !== "account" : p.offeredFor !== "participant"));
  return fits ? `/venue/${venueId}#membership` : "";
}

/**
 * A member's place refused, said with why and where to renew: a
 * participant's membership that ended before the session
 * (`MV6_ENDS_BEFORE`) or none (`ENT_MEMBERS_PLACE`); the customer's own
 * (`MV6_OWN_ENDS_BEFORE`, `MV6_OWN_NOT_MEMBER`). `vars.renew` is the path to
 * renew or buy online, "" where the venue does it at the counter. A
 * membership suspended on the day: `MS7_SUSPENDED`, `MS7_OWN_SUSPENDED`.
 */
export async function coverRefusal(venueId: number, c: MemberCover): Promise<Refusal> {
  // Suspended on the day: nothing to renew; the venue reactivates it (lib/membership-suspensions.ts).
  if (c.lapse?.kind === "suspended")
    return c.participantId !== null ? refuse("MS7_SUSPENDED", { name: c.name, date: c.date }) : refuse("MS7_OWN_SUSPENDED", { date: c.date });
  const renew = await renewPath(venueId, c.participantId !== null);
  const ended = c.lapse?.kind === "ended" ? c.lapse.until : null;
  if (c.participantId !== null)
    return ended ? refuse("MV6_ENDS_BEFORE", { name: c.name, until: ended, date: c.date, renew }) : refuse("ENT_MEMBERS_PLACE", { name: c.name, renew });
  return ended ? refuse("MV6_OWN_ENDS_BEFORE", { until: ended, date: c.date, renew }) : refuse("MV6_OWN_NOT_MEMBER", { date: c.date, renew });
}

/**
 * Who may take a place on a session at a members-only venue (ADR 0025, and
 * the owner's decision of 27 October 2026 on membership validity): each
 * person taking a place of a shared-capacity session (a facility's places, a
 * class) must be a member themself on every date booked, whatever today's
 * answer is. Each participant named: their own membership, or a family
 * membership naming them; a guardian's own membership never covers a child
 * it does not name. The customer's own place, where they take one
 * (`customer`): their own membership on that date, or a place on the
 * venue's list then. Reserving a resource whole stays the booker's privilege
 * (a member may book a court for their children), checked when it is made
 * (lib/access.ts), so it asks nothing here. The one check every path makes:
 * online, the counter, the venue's API key, a group of courts, a
 * waiting-list offer and its claim, a class and a move. The refusal says
 * why (a membership ending before the session, with its date) and where to
 * renew (`coverRefusal`).
 */
export async function membersOnlyRefusal(input: {
  venueId: number;
  court: Pick<Court, "capacity">;
  classId?: number | null;
  participants: { id: number; name: string }[];
  /** The customer, where they take a place themself: who is booking, by `membershipOf`'s rule. */
  customer?: Booker | null;
  dates: string[];
}): Promise<Refusal | null> {
  const lacking = await membersLacking(input);
  return lacking ? coverRefusal(input.venueId, lacking) : null;
}

/** The first person (the customer first) and date a members' session would take a place for that no membership covers, or null. */
export async function membersLacking(input: {
  venueId: number;
  court: Pick<Court, "capacity">;
  classId?: number | null;
  participants: { id: number; name: string }[];
  customer?: Booker | null;
  dates: string[];
}): Promise<MemberCover | null> {
  if ((input.participants.length === 0 && !input.customer) || !takesPlaces(input.court, input.classId)) return null;
  const { accessSettings } = await import("./access");
  if ((await accessSettings(input.venueId)).access !== "members") return null;
  const dates = [...input.dates].sort();
  const people = [...(input.customer ? [{ participantId: null, name: "" }] : []), ...input.participants.map((p) => ({ participantId: p.id, name: p.name }))];
  for (const who of people)
    for (const date of dates) {
      const cover = await memberCover(input.venueId, who, who.participantId === null ? (input.customer ?? null) : null, date);
      if (!cover.covered) return cover;
    }
  return null;
}

/**
 * Before somebody takes part: everybody with a place on this booking whose
 * membership no longer covers its date, where it is a place on a members'
 * session (a members-only venue's shared-capacity session or class). Asked
 * at check-in (the desk warns, self check-in refuses), and before a door
 * code is given. The customer's own place by the booking's number, or the
 * account that made it (staff took the number on their word, and online the
 * booking was checked by the account's); a place on the venue's list
 * counts as it does for booking. Empty where nothing is asked.
 */
export async function participationLapses(bookingId: number): Promise<MemberCover[]> {
  const b = (await getDb()
    .prepare(
      `SELECT b.date, b.name, b.phone, b.user_id, b.class_id, c.venue_id, c.capacity FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?`
    )
    .get(bookingId)) as { date: string; name: string; phone: string; user_id: number | null; class_id: number | null; venue_id: number; capacity: number } | undefined;
  if (!b || !takesPlaces({ capacity: Number(b.capacity) }, b.class_id)) return [];
  const { accessSettings } = await import("./access");
  if ((await accessSettings(b.venue_id)).access !== "members") return [];
  const out: MemberCover[] = [];
  for (const place of await placesOf(bookingId)) {
    if (!place.customer && place.participantId === null) continue;
    const cover = await memberCover(
      b.venue_id,
      { participantId: place.customer ? null : place.participantId, name: place.name ?? (place.customer ? b.name : ""), placeId: place.placeId },
      place.customer ? { phone: b.phone, userId: b.user_id } : null,
      b.date
    );
    if (!cover.covered) out.push(cover);
  }
  return out;
}

/**
 * `placeConcessions` from a booking request: `[{ participantId, concessionId }]`,
 * `participantId` null for the customer's own place. An empty list where none
 * is asked for; null where it is not that shape. One per person.
 */
export function readPlaceConcessions(raw: unknown): { participantId: number | null; concessionId: number }[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 13) return null;
  const out: { participantId: number | null; concessionId: number }[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const { participantId, concessionId } = item as Record<string, unknown>;
    if (!Number.isInteger(concessionId) || (concessionId as number) <= 0) return null;
    if (participantId !== null && participantId !== undefined && (!Number.isInteger(participantId) || (participantId as number) <= 0)) return null;
    const who = (participantId as number | null | undefined) ?? null;
    if (out.some((o) => o.participantId === who)) return null;
    out.push({ participantId: who, concessionId: concessionId as number });
  }
  return out;
}

/** The English for a phrase of this module's, for logs and the server's English fields. */
export const englishPhrase = (key: Phrase, vars?: Record<string, string | number>) => ENGLISH(key, vars);
