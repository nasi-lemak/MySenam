import { absenceNoticesOf, recordAbsenceNotice, withdrawAbsenceNotice, type SessionRef } from "./attendance";
import { bookingCancelTerms } from "./cancel-policy";
import { refuse } from "./entitlements";
import { guardianshipOf, bookingPlaces } from "./participants";
import { accountHasBooking, courtZone, getBookingById } from "./store";
import { slotStartsAt } from "./time";
import type { Booking, Refusal } from "./types";
import { makeupOnBooking, type Makeup } from "./class-makeups";
import { placeMoveState, type PlaceMoveState } from "./class-place-moves";
import { placeReleaseState, releasePlace, takeBackPlace, type PlaceReleaseState } from "./class-place-releases";

/**
 * "Can't come" for a class place (docs/features/programmes.md#cant-come-to-a-class): what a customer, or a child's guardian, does
 * when somebody is ill on the day.
 *
 * - **Before the venue's free-cancellation cutoff**, for whoever may cancel the booking (its customer: the account that made it, or
 *   by its code and number), can't come *is* cancelling: the existing cancellation (lib/store.ts `customerCancel`), with its refund
 *   rules exactly as they are. Nothing here moves money; this module only says so (`stage: "cancel"`) and refuses a notice then
 *   (`ABS_CANCEL_INSTEAD`), so nobody gives up a refund they are owed by tapping the wrong button.
 * - **After the cutoff, until the session starts**, it is an absence notice: each place on the booking (a class enrolment is one
 *   person's place) is marked `excused` in the register as the customer's word (lib/attendance.ts `recordAbsenceNotice`), the place
 *   is kept and nothing is refunded. A late cancellation, where the venue's terms allow one (a share kept, or giving the place back),
 *   stays the existing Cancel button's, unchanged.
 * - **A guardian who did not book it** (a live relationship to the child on the place: lib/participants.ts `guardianshipOf` with
 *   `live`) cannot cancel somebody else's booking, so for them can't come is always the notice, until the session starts, for their
 *   own children's places on it only.
 * - Taken back (`withdrawNotice`) until the session starts, while nobody at the venue has marked over it.
 * - **A make-up** (lib/class-makeups.ts): a notice given after the cutoff and before the start, on a class that offers make-ups, earns
 *   one place in another session of the same class, at no price, until the missed date plus the class's days. Taking the notice back
 *   withdraws it while unused, and is refused once it is used (`ABS_MAKEUP_USED`). A co-guardian's notice before the cutoff earns none.
 * - **Moving the place instead** (lib/class-place-moves.ts): before the cutoff, on a class that lets customers move their own place,
 *   the booking's customer or a live guardian of the child may move it once to another session of the same class at the same price;
 *   `move` says whether this place can be, or why not.
 *
 * - **Giving the place up for somebody else** (lib/class-place-releases.ts): a separate act, never what can't come does. After the
 *   cutoff, where the booking's terms allow no cancelling online, whoever booked a paid place may give it up for that one session,
 *   nothing refunded, the class's waiting list offered it, and take it back until somebody has been offered it; `release` says
 *   whether, what it does, or why not.
 *
 * A notice records what the customer said, never verified, and changes nothing else: no money, pass entry, membership benefit, strike
 * or waiting list.
 */

export type CantComeStage = "cancel" | "notice" | "closed";

/** Who asks: a signed-in account, or the booking's customer by its code and number (My Booking). */
export type AbsenceActor = { kind: "account"; userId: number; name: string } | { kind: "guest"; name: string };

export interface CantCome {
  bookingId: number;
  /** `cancel`: before the cutoff, cancelling is the way (with the usual refund); `notice`: tell the venue; `closed`: begun, over or cancelled. */
  stage: CantComeStage;
  /** The notice stands for every place this actor speaks for. */
  noticeGiven: boolean;
  /** This actor may cancel the booking (it is theirs); a co-guardian may not. */
  booker: boolean;
  cutoffHours: number;
  /** The make-up this notice earned, where the class offers them: until when, and whether it is used or expired. */
  makeup: Makeup | null;
  /** Moving the place to another session instead, where the class lets customers and it is before the cutoff: open, or why not. */
  move: PlaceMoveState;
  /** Giving the place up for this session, for somebody else (lib/class-place-releases.ts): open with what it does, why not, or given up. */
  release: PlaceReleaseState;
}

interface Standing {
  booking: Booking;
  booker: boolean;
  /** The register keys of the places this actor speaks for. */
  keys: string[];
}

/** Whose places on the booking this actor may give notice for, or null: not theirs to see. */
async function standing(booking: Booking, actor: AbsenceActor): Promise<Standing | null> {
  const places = await bookingPlaces(booking.id);
  const keyOf = (p: (typeof places)[number]) => (p.customer ? `c:${booking.id}` : p.participantId !== null ? `p:${booking.id}:${p.participantId}` : null);
  const all = places.map(keyOf).filter((k): k is string => k !== null);
  if (actor.kind === "guest") return { booking, booker: true, keys: all };
  if (await accountHasBooking(actor.userId, booking.id)) return { booking, booker: true, keys: all };
  // A guardian of a child on it, by a live relationship only: their children's places, never anybody else's on the booking.
  const keys: string[] = [];
  for (const p of places) {
    if (p.customer || p.participantId === null) continue;
    if (await guardianshipOf(actor.userId, p.participantId, { live: true })) keys.push(`p:${booking.id}:${p.participantId}`);
  }
  return keys.length > 0 ? { booking, booker: false, keys } : null;
}

const ref = (b: Booking): SessionRef => ({ kind: "class", id: b.classId as number });

async function stageOf(s: Standing, now: Date): Promise<{ stage: CantComeStage; cutoffHours: number; pastCutoff: boolean }> {
  const b = s.booking;
  const cutoffHours = (await bookingCancelTerms(b.id))?.cutoffHours ?? 0;
  if (b.status !== "confirmed") return { stage: "closed", cutoffHours, pastCutoff: true };
  const start = slotStartsAt(b.date, b.startMin / 60, await courtZone(b.courtId)).getTime();
  const hours = (start - now.getTime()) / 3_600_000;
  if (hours <= 0) return { stage: "closed", cutoffHours, pastCutoff: true };
  // The same test as cancelling (lib/time.ts isWithinCancelWindow): at or beyond the cutoff, it is still free to cancel.
  const pastCutoff = hours < cutoffHours;
  if (s.booker && !pastCutoff) return { stage: "cancel", cutoffHours, pastCutoff };
  return { stage: "notice", cutoffHours, pastCutoff };
}

async function find(bookingId: number, actor: AbsenceActor): Promise<Standing | Refusal> {
  const booking = await getBookingById(bookingId);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  const s = await standing(booking, actor);
  if (!s) return refuse("BOOKING_NOT_FOUND");
  if (booking.classId === null) return refuse("ABS_NOT_CLASS");
  return s;
}

/** Where can't come stands for this booking and this actor. */
export async function cantComeFor(bookingId: number, actor: AbsenceActor, now = new Date()): Promise<({ ok: true } & CantCome) | Refusal> {
  const s = await find(bookingId, actor);
  if ("ok" in s) return s;
  const { stage, cutoffHours } = await stageOf(s, now);
  const given = await absenceNoticesOf(ref(s.booking), s.keys);
  return {
    ok: true,
    bookingId,
    stage,
    noticeGiven: s.keys.length > 0 && s.keys.every((k) => given.includes(k)),
    booker: s.booker,
    cutoffHours,
    makeup: await makeupOnBooking(bookingId, s.keys, now),
    move: stage === "closed" ? null : await placeMoveState(bookingId, actor.kind === "account" ? { kind: "account", userId: actor.userId } : { kind: "guest" }, now),
    release: await placeReleaseState(bookingId, actor, now),
  };
}

/**
 * Give the place up for this one session (`give-up`), or take it back (`take-back`): lib/class-place-releases.ts, which says when and
 * on what terms. Answers the card as it stands after, and whether somebody on the waiting list was offered the place.
 */
export async function releaseFor(
  bookingId: number,
  actor: AbsenceActor,
  what: "give-up" | "take-back",
  now = new Date()
): Promise<({ ok: true; offered: boolean } & CantCome) | Refusal> {
  let offered = false;
  if (what === "give-up") {
    const done = await releasePlace(bookingId, actor, now);
    if (!done.ok) return done;
    offered = done.offered;
  } else {
    const done = await takeBackPlace(bookingId, actor, now);
    if (!done.ok) return done;
  }
  const card = await cantComeFor(bookingId, actor, now);
  if (!card.ok) return card;
  return { ...card, offered };
}

/** Give the notice: after the cutoff (or as a guardian who did not book it), before the session starts. */
export async function giveNotice(bookingId: number, actor: AbsenceActor, now = new Date()): Promise<({ ok: true } & CantCome) | Refusal> {
  const s = await find(bookingId, actor);
  if ("ok" in s) return s;
  const { stage, pastCutoff } = await stageOf(s, now);
  if (stage === "closed") return refuse("ABS_STARTED");
  if (stage === "cancel") return refuse("ABS_CANCEL_INSTEAD");
  // Past the cutoff, before the start: a make-up where the class offers one (lib/class-makeups.ts).
  const done = await recordAbsenceNotice(ref(s.booking), s.keys, { userId: actor.kind === "account" ? actor.userId : null, name: actor.name }, now, pastCutoff);
  if (!done.ok) return done;
  return cantComeFor(bookingId, actor, now);
}

/** Take the notice back (they can come after all), before the session starts. */
export async function withdrawNotice(bookingId: number, actor: AbsenceActor, now = new Date()): Promise<({ ok: true } & CantCome) | Refusal> {
  const s = await find(bookingId, actor);
  if ("ok" in s) return s;
  const { stage } = await stageOf(s, now);
  if (stage === "closed") return refuse("ABS_STARTED");
  const done = await withdrawAbsenceNotice(ref(s.booking), s.keys, now);
  if (!done.ok) return done;
  return cantComeFor(bookingId, actor, now);
}
