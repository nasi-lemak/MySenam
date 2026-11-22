import { getDb } from "./db";
import { membershipOf, placeFor, type Booker } from "./entitlements";
import { NO_CLASSES_INCLUDED, type ClassSession, type ClassesIncluded, type Membership } from "./types";

/**
 * Classes included in a membership (the team's decisions of 22 November 2026, the owner having left them to it;
 * docs/features/pricing.md#classes-included-in-a-membership; migration 0371).
 *
 * - **A plan's setting.** *Classes included*: none (the default, a class place at the class's price), unlimited, or N a
 *   month (1–60), of some activities (spin and yoga, say) or every class (lib/membership-plans.ts). A membership carries it
 *   as it was sold (ADR 0071).
 * - **The place costs nothing.** When the person a membership covers (its holder's own place, a participant whose own it is,
 *   or a dependant a family membership names) takes a place in a class it includes, on a date it is live and not suspended
 *   (`membershipOf`, which asks both for the session's date), the enrolment is at nothing and a `membership` row of
 *   `place_benefits` keeps the class's price taken off, as a court booking's member price is kept: receipts, reports and
 *   refunds read it as they read that. Every other place pays as before.
 * - **N a month** counts the places that membership gave that person in the calendar month of the session's date: each
 *   live `membership` benefit on a class enrolment still confirmed, or cancelled late (a late cancellation or a no-show
 *   uses it). Cancelled before the cutoff, or by the venue, the benefit is reversed and the place given back
 *   (`giveBackIncludedTx`). The next place after N pays the class's price. One included place per person per session.
 *   Counted under the membership's row lock, so two enrolments at once cannot both take the last one.
 * - **Not combined.** A make-up place is free already; a term is sold as one at its share off; a pass or a promo code is not
 *   used on an included place (lib/store.ts).
 */

/** The classes a membership includes, as its term carries them. */
export function classesOf(m: Membership): ClassesIncluded {
  return m.benefits?.classesIncluded ?? NO_CLASSES_INCLUDED;
}

/** The month a session counts in: its own date's calendar month (`2026-12`). */
export const monthOf = (date: string) => date.slice(0, 7);

/** How a membership stands for one person's place in one session. */
export type Included =
  | { included: true; membershipId: number; kind: "unlimited" | "monthly"; perMonth: number | null; used: number; month: string }
  | {
      included: false;
      membershipId: number;
      /** `used-up`: the month's allowance is taken; `session`: an included place in this session already. */
      why: "used-up" | "session";
      kind: "unlimited" | "monthly";
      perMonth: number | null;
      used: number;
      month: string;
    };

const personSql = (participantId: number | null) => (participantId === null ? "pb.participant_id IS NULL" : "pb.participant_id = ?");
const personArgs = (participantId: number | null) => (participantId === null ? [] : [participantId]);
/** A benefit that counts: its enrolment still stands, or was cancelled late (a no-show stands, and counts). */
const COUNTS = "pb.kind = 'membership' AND pb.reversed_at IS NULL AND b.class_id IS NOT NULL AND (b.status = 'confirmed' OR b.late_cancelled = 1)";

/** Places this membership has given this person in classes in a month (not counting `except`, a booking being moved). */
export async function usedInMonth(membershipId: number, participantId: number | null, month: string, except: number | null = null): Promise<number> {
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(*)::int AS n FROM place_benefits pb JOIN bookings b ON b.id = pb.booking_id
        WHERE pb.membership_id = ? AND ${personSql(participantId)} AND ${COUNTS} AND substr(b.date, 1, 7) = ? AND b.id <> ?`
    )
    .get(membershipId, ...personArgs(participantId), month, except ?? 0)) as { n: number };
  return Number(row.n);
}

/**
 * Whether this membership includes this session for this person, and how many of the month it has given: null where it
 * includes no classes, or not this one's activity. Asks nothing of the membership's dates or suspensions: the caller found
 * it live on the session's date (`membershipOf`), or checks it (`movableWith`).
 */
export async function includedBy(m: Membership, session: Pick<ClassSession, "id" | "sport" | "date" | "price">, participantId: number | null, except: number | null = null): Promise<Included | null> {
  const classes = classesOf(m);
  if (classes.kind === "none" || !(Number(session.price) > 0)) return null;
  if (classes.activities && !classes.activities.includes(session.sport)) return null;
  const month = monthOf(session.date);
  const used = classes.kind === "monthly" ? await usedInMonth(m.id, participantId, month, except) : 0;
  const base = { membershipId: m.id, kind: classes.kind, perMonth: classes.perMonth, used, month };
  const inSession = await getDb()
    .prepare(`SELECT 1 AS x FROM place_benefits pb JOIN bookings b ON b.id = pb.booking_id WHERE b.class_id = ? AND pb.membership_id = ? AND ${personSql(participantId)} AND ${COUNTS} AND b.id <> ? LIMIT 1`)
    .get(session.id, m.id, ...personArgs(participantId), except ?? 0);
  if (inSession) return { ...base, included: false, why: "session" };
  if (classes.kind === "monthly" && used >= (classes.perMonth ?? 0)) return { ...base, included: false, why: "used-up" };
  return { ...base, included: true };
}

/** The membership that covers this person on the session's date, and how it stands for this session (`includedBy`). */
export async function includedFor(session: ClassSession, participantId: number | null, booker: Booker): Promise<Included | null> {
  const m = await membershipOf(session.venueId, participantId, booker, session.date);
  return m ? includedBy(m, session, participantId) : null;
}

/**
 * In the enrolment's transaction, once its booking is made: where a membership includes this place, it is taken. The
 * membership's row is locked first and the month counted under it, so two enrolments at once take its last place once.
 * Writes the `membership` benefit for the class's price on the person's place and answers true: the caller prices the
 * enrolment at nothing. False: the place pays as before.
 */
export async function takeIncludedPlaceTx(input: { session: ClassSession; bookingId: number; participantId: number | null; booker: Booker }): Promise<boolean> {
  const db = getDb();
  const m = await membershipOf(input.session.venueId, input.participantId, input.booker, input.session.date);
  if (!m || classesOf(m).kind === "none") return false;
  await db.prepare("SELECT id FROM memberships WHERE id = ? FOR UPDATE").get(m.id);
  const how = await includedBy(m, input.session, input.participantId, input.bookingId);
  if (!how?.included) return false;
  const place = await placeFor(input.bookingId, input.participantId);
  await db
    .prepare("INSERT INTO place_benefits (booking_id, place_id, participant_id, kind, membership_id, amount) VALUES (?, ?, ?, 'membership', ?, ?)")
    .run(input.bookingId, place?.placeId ?? null, input.participantId, m.id, Number(input.session.price));
  return true;
}

/**
 * In a cancellation's transaction, with the booking claimed: a class place a membership included, cancelled before the
 * cutoff or by the venue, gives the place back to the month (its benefit reversed, `cancelled`). A late cancellation does
 * not call this: the place stays used, as a no-show's does.
 */
export async function giveBackIncludedTx(bookingId: number): Promise<boolean> {
  const done = await getDb()
    .prepare(
      `UPDATE place_benefits SET reversed_at = now(), reversed_why = 'cancelled'
        WHERE booking_id = ? AND kind = 'membership' AND reversed_at IS NULL AND EXISTS (SELECT 1 FROM bookings b WHERE b.id = place_benefits.booking_id AND b.class_id IS NOT NULL)`
    )
    .run(bookingId);
  return done.changes > 0;
}

/** The membership that priced this class enrolment's place, where one did (its live benefit), else null. */
export async function includingMembership(bookingId: number): Promise<{ membershipId: number; participantId: number | null } | null> {
  const row = (await getDb()
    .prepare("SELECT membership_id, participant_id FROM place_benefits WHERE booking_id = ? AND kind = 'membership' AND reversed_at IS NULL AND membership_id IS NOT NULL ORDER BY id LIMIT 1")
    .get(bookingId)) as { membership_id: number; participant_id: number | null } | undefined;
  return row ? { membershipId: row.membership_id, participantId: row.participant_id } : null;
}

/**
 * Moving a place a membership included (lib/class-place-moves.ts): it may go where the same membership includes the new
 * session too, for the same person, on its date (live, not suspended, still covering them), with the new month's allowance
 * left (the place itself not counted). True: it may (and a place no membership priced always may); false: it may not
 * (`PMV_BENEFIT`). Asked under the membership's row lock when `lock` is set.
 */
export async function movableWith(bookingId: number, to: ClassSession, opts: { lock?: boolean } = {}): Promise<boolean> {
  const held = await includingMembership(bookingId);
  if (!held) return true;
  const { membershipById } = await import("./store");
  if (opts.lock) await getDb().prepare("SELECT id FROM memberships WHERE id = ? FOR UPDATE").get(held.membershipId);
  const m = await membershipById(held.membershipId);
  if (!m || m.status !== "active" || m.startsOn > to.date || m.expiresOn < to.date) return false;
  const covers = held.participantId === null ? m.holderParticipantId === null : m.holderParticipantId === held.participantId || (m.covers ?? []).some((c) => c.id === held.participantId);
  if (!covers) return false;
  const { suspensionOn } = await import("./membership-suspensions");
  if (await suspensionOn(m.id, to.date)) return false;
  const how = await includedBy(m, to, held.participantId, bookingId);
  return how?.included === true;
}

/** The form's line, before enrolling: for each person, how the membership that covers them on the date stands for this session. */
export async function includedPreview(
  session: ClassSession,
  people: { participantId: number | null; name: string }[],
  booker: Booker
): Promise<{ participantId: number | null; name: string; included: boolean; kind: "unlimited" | "monthly"; perMonth: number | null; left: number | null; month: string; why: "used-up" | "session" | null }[]> {
  const out = [];
  for (const p of people) {
    const how = await includedFor(session, p.participantId, booker);
    if (!how) continue;
    out.push({
      participantId: p.participantId,
      name: p.name,
      included: how.included,
      kind: how.kind,
      perMonth: how.perMonth,
      left: how.kind === "monthly" ? Math.max(0, (how.perMonth ?? 0) - how.used) : null,
      month: how.month,
      why: how.included ? null : how.why,
    });
  }
  return out;
}
