import { getDb } from "./db";
import { holdPolicy } from "./holds";
import { courtDay, courtFor, courtOffers, getCourt, quoteFor, signOffNeeded } from "./store";
import { claimBuffers, policyBuffers, soldByGame } from "./booking-rules";
import { fits, occupantsOn } from "./claims";
import { LISTED_PUBLICLY } from "./listing";
import { isBookableDate } from "./time";
import { MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS } from "./types";
import { venueRecruitmentHoldPolicy } from "./venue-recruitment-hold-policy";
import type { GroupPlanView } from "./group-plans";

export interface RecruitmentApprovalPolicy {
  minutes: number;
  maxActive: number;
  resaleMinutes: number;
}

/** Use the authoritative venue policy reader, never a manager's payload. */
export async function recruitmentApprovalPolicy(venueId: number): Promise<RecruitmentApprovalPolicy | null> {
  const p = await venueRecruitmentHoldPolicy(venueId);
  return p && p.minutes !== null ? { minutes: p.minutes, maxActive: p.maxActive, resaleMinutes: p.resaleMinutes } : null;
}

export interface RecruitmentSlot {
  venueId: number;
  courtId: number;
  date: string;
  startMin: number;
  endMin: number;
  choices: GroupPlanView["choices"];
}

/** Exact-court check, not the cheapest-court-at-venue search. Use the same
 * date-specific court policy, public price, supervision check and buffers as
 * ordinary checkout. Reading availability is advisory; the DB decides. */
export async function eligibleRecruitmentSlot(slot: RecruitmentSlot) {
  const venue = await getDb().prepare(`
    SELECT v.book_ahead_days FROM venues v WHERE v.id = ? AND ${LISTED_PUBLICLY} AND v.access = 'public'
  `).get(slot.venueId) as { book_ahead_days: number | null } | undefined;
  if (!venue || !(await holdPolicy(slot.venueId)).active) return null;
  const found = await getCourt(slot.courtId);
  if (!found || found.venueId !== slot.venueId || !courtOffers(found, slot.choices.sport) ||
      found.capacity !== 1 || found.classesOnly || found.perPlayer || found.deposit !== 0) return null;
  const court = courtFor(found, slot.choices.sport);
  const day = await courtDay(court, slot.date);
  if (day.closed || day.policy.laneOnArrival || soldByGame(day.policy) || day.policy.signOff || day.policy.certification ||
      await signOffNeeded(court, slot.venueId, slot.choices.sport) ||
      !isBookableDate(slot.date, day.zone, Math.min(venue.book_ahead_days ?? MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS))) return null;
  const quote = await quoteFor({ courtId: court.id, sport: slot.choices.sport, date: slot.date,
    start: slot.startMin, end: slot.endMin, players: slot.choices.people });
  if (!quote.ok || !quote.allowed || quote.span.start !== slot.startMin || quote.span.end !== slot.endMin ||
      !Number.isFinite(quote.quote.total) || quote.quote.total <= 0) return null;
  const held = (await occupantsOn([court], slot.date, day.zone)).get(court.id)!;
  if (!fits(held, 1, quote.span, policyBuffers(day.policy))) return null;
  return { court, zone: day.zone, buffers: claimBuffers(day.policy) };
}

export async function recruitmentSlotEligible(slot: RecruitmentSlot): Promise<boolean> {
  return (await eligibleRecruitmentSlot(slot)) !== null;
}
