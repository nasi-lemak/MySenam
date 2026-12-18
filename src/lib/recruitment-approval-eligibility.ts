import { getDb } from "./db";
import { holdPolicy } from "./holds";
import { searchAvailability } from "./store";
import type { GroupPlanView } from "./group-plans";

export interface RecruitmentApprovalPolicy {
  minutes: number;
  maxActive: number;
  resaleMinutes: number;
}

const int = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

/** The policy draft is independent of this draft. Until its columns exist
 * (or when a venue has opted out), this reader refuses all requests. Never
 * take these limits from a manager's approval payload. */
export async function recruitmentApprovalPolicy(venueId: number): Promise<RecruitmentApprovalPolicy | null> {
  const row = await getDb().prepare(`
    SELECT (to_jsonb(v)->>'recruitment_hold_minutes')::int AS minutes,
      (to_jsonb(v)->>'recruitment_hold_max_active')::int AS "maxActive",
      (to_jsonb(v)->>'recruitment_hold_resale_minutes')::int AS "resaleMinutes"
    FROM venues v WHERE id = ?
  `).get(venueId) as RecruitmentApprovalPolicy | undefined;
  return row && int(row.minutes, 15, 120) && int(row.maxActive, 1, 3) && int(row.resaleMinutes, 120, 1440)
    ? row : null;
}

export interface RecruitmentSlot {
  venueId: number;
  courtId: number;
  date: string;
  startMin: number;
  endMin: number;
  choices: GroupPlanView["choices"];
}

/** This is an eligibility reading, not a reservation. The eventual capacity
 * writer must use the real claim constraints in the same transaction as approval. */
export async function recruitmentSlotEligible(slot: RecruitmentSlot): Promise<boolean> {
  if (!(await holdPolicy(slot.venueId)).active) return false;
  const rows = await searchAvailability({
    sport: slot.choices.sport, date: slot.date, area: slot.choices.area || undefined,
    venueIds: [slot.venueId], fromMin: slot.startMin, toMin: slot.startMin,
    minutes: slot.endMin - slot.startMin, places: slot.choices.people, limit: 1,
  });
  const r = rows[0];
  return !!r && r.venue.id === slot.venueId && r.venue.access === "public" &&
    r.court.id === slot.courtId && r.court.capacity === 1 && !r.court.classesOnly &&
    r.court.deposit === 0 && r.startMin === slot.startMin && r.endMin === slot.endMin &&
    Number.isFinite(r.totalPrice) && r.totalPrice > 0 && !r.needs && !r.games && !r.laneOnArrival;
}
