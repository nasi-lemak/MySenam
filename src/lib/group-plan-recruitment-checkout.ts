import { getDb, withTransaction } from "./db";
import { bookingTerms } from "./booking-terms";
import { validPlanToken } from "./group-plans";
import { proposalLocked } from "./group-plan-recruitment-approval";
import { eligibleRecruitmentSlot, recruitmentApprovalPolicy } from "./recruitment-approval-eligibility";
import { lockCourts } from "./claims";
import { rangeLiteral } from "./interval";
import { holdNewBookings, holdPolicy, PAYMENT_PAGE_MINUTES } from "./holds";
import { getCourt, createBooking, getBookingById } from "./store";
import { policyCheck } from "./limits";
import { contactRefusal } from "./contact-fields";
import { phoneNumber, phoneRefusal } from "./phone-check";
import { longEnough } from "./phone";
import { waiverRefusal } from "./waivers";
import { owingCustomer } from "./notices-owed";
import { rememberLocale } from "./notify";
import type { Booking, Refusal } from "./types";
import type { Locale } from "./i18n";

type Failure = { ok: false; reason: "invalid" | "notFound" | "inactive" | "stale" | "unavailable" | "tooLate" | "priceChanged" | "termsChanged" | "bookingRefused";
  currentTotalCents?: number; refusal?: Refusal };
type Success = { ok: true; bookingId: number; code: string; holdUntil: string | null; totalPrice: number;
  state: "awaitingPayment" | "standing" | "ended"; replayed: boolean };
type Result = Failure | Success;
type RequestRow = {
  id: number; venue_id: number; court_id: number; proposal_generation: number; recovery_revision: number;
  slot_date: string; start_min: number; end_min: number; approved_at: unknown | null;
  released_at: unknown | null; release_reason: string | null; converted_booking_id: number | null;
  expires_ms: number | null; resale_minutes: number | null;
};
const UTC = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const failure = (reason: Failure["reason"], extra: Omit<Partial<Failure>, "ok" | "reason"> = {}): Failure => ({ ok: false, reason, ...extra });
class ConversionStopped extends Error {
  constructor(readonly result: Failure) { super(result.reason); }
}
const stop = (result: Failure): never => { throw new ConversionStopped(result); };

async function requestFor(planId: string, ownerId: number, requestId: number, lock = false) {
  return await getDb().prepare(`SELECT id, venue_id, court_id, proposal_generation, recovery_revision, slot_date, start_min, end_min,
    approved_at, released_at, release_reason, converted_booking_id, resale_minutes,
    (extract(epoch FROM grant_expires_at) * 1000)::float8 AS expires_ms
    FROM group_plan_recruitment_requests WHERE id = ? AND plan_id = ? AND owner_id = ?${lock ? " FOR UPDATE" : ""}`)
    .get(requestId, planId, ownerId) as RequestRow | undefined;
}

function answer(booking: Booking, now: number, replayed: boolean): Success {
  const state = booking.status !== "confirmed" ? "ended"
    : booking.paymentStatus === "paid" || Number(booking.depositPaid ?? 0) > 0 ? "standing"
    : booking.holdUntil && booking.holdUntil > UTC(now) ? "awaitingPayment" : "ended";
  return { ok: true, bookingId: booking.id, code: booking.code, holdUntil: booking.holdUntil ?? null, totalPrice: booking.totalPrice, state, replayed };
}

/**
 * Staged internal checkout, NOT an HTTP handler. Caller supplies the
 * authenticated session's account id, never a body-supplied owner. No
 * gateway, cash, credit or contribution is collected inside this transaction.
 * The owner must already have signed the current waiver, if any.
 *
 * Any refusal after taking a provisional claim down is THROWN, not returned,
 * to roll the entire conversion back. On success the ordinary booking and
 * its payment hold, all capacity claims and the durable retry pointer commit
 * as one. The usual payment pipeline determines whether it ever stands.
 */
export async function convertRecruitmentHold(ownerId: number, input: {
  planId: string; requestId: number; expectedTotalCents: number; expectedTermsVersion: string; locale: Locale;
}): Promise<Result> {
  if (!validId(ownerId) || !validId(input.requestId) || !validPlanToken(input.planId) ||
      !Number.isSafeInteger(input.expectedTotalCents) || input.expectedTotalCents <= 0 ||
      typeof input.expectedTermsVersion !== "string" || !/^[a-f0-9]{16}$/.test(input.expectedTermsVersion)) return failure("invalid");
  try {
    return await withTransaction(async (): Promise<Result> => {
      const db = getDb();
      const first = await requestFor(input.planId, ownerId, input.requestId);
      if (!first) return failure("notFound");
      // Same order as approval: venue, plan, request, then its floor.
      await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(first.venue_id);
      const p = await proposalLocked(input.planId, ownerId);
      const r = await requestFor(input.planId, ownerId, input.requestId, true);
      const account = await db.prepare("SELECT name, phone, email FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL").get(ownerId) as
        { name: string; phone: string; email: string } | undefined;
      if (!r || !account) return failure("notFound");
      const time = async () => (await db.prepare("SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms").get() as { ms: number }).ms;

      // A retry need not have a still-current proposal, but can only see its
      // own original booking. Never renew its hold or create another one.
      if (r.release_reason === "converted") {
        if (r.converted_booking_id === null) return failure("inactive");
        const owned = await db.prepare("SELECT id FROM bookings WHERE id = ? AND user_id = ?").get(r.converted_booking_id, ownerId);
        const booked = owned ? await getBookingById(r.converted_booking_id) : null;
        return booked ? answer(booked, await time(), true) : failure("inactive");
      }
      if (r.approved_at === null || r.released_at !== null || r.expires_ms === null || r.expires_ms <= await time()) return failure("inactive");
      if (!p || p.courtId !== r.court_id || p.venueId !== r.venue_id || p.generation !== r.proposal_generation ||
          p.revision !== r.recovery_revision || p.date !== r.slot_date || p.startMin !== r.start_min || p.endMin !== r.end_min) return failure("stale");
      const court = await getCourt(p.courtId);
      if (!court || court.venueId !== p.venueId || court.capacity !== 1) return failure("unavailable");
      await lockCourts([court]);
      const policy = await recruitmentApprovalPolicy(p.venueId);
      const pay = await holdPolicy(p.venueId);
      if (!policy || !pay.active || r.resale_minutes === null) return failure("unavailable");
      // The approved resale floor cannot be weakened by conversion. Honor a
      // stricter current venue floor too. A full payment-page window must fit.
      const cutoff = p.startsAtMs - Math.max(r.resale_minutes, policy.resaleMinutes) * 60_000;
      if (cutoff - await time() < (PAYMENT_PAGE_MINUTES + 1) * 60_000) return failure("tooLate");

      const terms = await bookingTerms(p.venueId, p.choices.sport);
      if (!terms || terms.version !== input.expectedTermsVersion) return failure("termsChanged");

      const contact = contactRefusal(account) ?? await phoneRefusal(ownerId);
      if (contact) return failure("bookingRefused", { refusal: contact });
      if (!phoneNumber(account.phone) || !longEnough(account.phone)) return failure("invalid");
      const checked = await policyCheck("customer", { venueId: p.venueId, phone: account.phone, userId: ownerId,
        signedIn: true, weeks: 1, dates: [p.date], canPayOnline: true, customerTakesPart: true });
      if (checked.refusal) return failure("bookingRefused", { refusal: checked.refusal });
      const unsigned = await waiverRefusal(p.venueId, account.phone, false);
      if (unsigned) return failure("bookingRefused", { refusal: unsigned });

      // Both the absolute approved range and all currently mapped spaces
      // must still be held. Do not convert a missing or partial claim.
      const held = await db.prepare(`SELECT h.id FROM group_plan_recruitment_holds h
        WHERE h.approval_request_id = ? AND h.during = ?::tstzrange AND h.expires_at > clock_timestamp()
          AND EXISTS (SELECT 1 FROM court_spaces s WHERE s.court_id = h.court_id)
          AND NOT EXISTS (SELECT 1 FROM court_spaces s WHERE s.court_id = h.court_id AND NOT EXISTS (
            SELECT 1 FROM claims c WHERE c.recruitment_hold_id = h.id AND c.space_id = s.space_id AND c.active))
      `).get(r.id, rangeLiteral(p.date, p.startMin, p.endMin, p.zone));
      if (!held) return failure("inactive");

      // This guarded transition is the linearization point. Its trigger
      // removes the provisional claims, but queues no waitlist for conversion.
      const consumed = await db.prepare(`UPDATE group_plan_recruitment_requests
        SET released_at = clock_timestamp(), release_reason = 'converted'
        WHERE id = ? AND released_at IS NULL AND grant_expires_at > clock_timestamp()`).run(r.id);
      if (consumed.changes !== 1) return failure("inactive");
      if (!(await eligibleRecruitmentSlot(p))) stop(failure("unavailable"));

      const made = await owingCustomer("booking_confirmed", () => createBooking({
        courtId: p.courtId, date: p.date, start: p.startMin, end: p.endMin, sport: p.choices.sport,
        name: account.name, phone: account.phone, email: account.email, userId: ownerId, by: "customer",
      }));
      if (!made.ok) return stop(failure("bookingRefused", { refusal: made }));
      const b = made.booking;
      const cents = Math.round(b.totalPrice * 100);
      if (cents <= 0 || cents !== input.expectedTotalCents) stop(failure("priceChanged", { currentTotalCents: cents }));
      if (b.test || b.status !== "confirmed" || b.paymentStatus !== "unpaid" || b.depositPaid || b.sharesPaid) stop(failure("unavailable"));

      await db.prepare("UPDATE bookings SET recruitment_resale_deadline = ? WHERE id = ?").run(UTC(cutoff), b.id);
      const until = await holdNewBookings([b.id], pay.minutes);
      if (!until || until <= UTC(await time())) stop(failure("tooLate"));
      await rememberLocale([b.id], input.locale);
      await db.prepare("UPDATE group_plan_recruitment_requests SET converted_booking_id = ? WHERE id = ?").run(b.id, r.id);
      return answer({ ...b, holdUntil: until }, await time(), false);
    });
  } catch (err) {
    if (err instanceof ConversionStopped) return err.result;
    throw err;
  }
}
