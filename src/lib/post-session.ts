/** A recent booking is a follow-up opportunity, not proof that its booker personally played. */
export const FOLLOW_UP_MS = 72 * 60 * 60 * 1000;

export function recentSessionEnd(endedAt: number, now: number): boolean {
  return Number.isFinite(endedAt) && endedAt <= now && now - endedAt < FOLLOW_UP_MS;
}

export type FollowUpKind = "court" | "learning" | "hosted";
export function followUpKind(booking: { classId: number | null; coachId?: number | null }, hosted: boolean): FollowUpKind {
  if (booking.classId != null || booking.coachId != null) return "learning";
  return hosted ? "hosted" : "court";
}

export interface PostSession {
  key: string;
  title: string;
  venue: string;
  when: string;
  sport: string;
  endsAt: number;
  detailsHref: string;
  kind: FollowUpKind;
  againCode?: string;
  againGame?: number;
  reviewHref?: string;
}
