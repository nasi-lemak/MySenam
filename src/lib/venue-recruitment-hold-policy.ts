import { getDb } from "./db";
import { readRecruitmentHoldPolicy, type RecruitmentHoldPolicy } from "./recruitment-hold-policy";

export async function venueRecruitmentHoldPolicy(venueId: number): Promise<RecruitmentHoldPolicy | null> {
  const row = await getDb().prepare(`
    SELECT recruitment_hold_minutes AS minutes, recruitment_hold_max_active AS "maxActive",
      recruitment_hold_resale_minutes AS "resaleMinutes" FROM venues WHERE id = ?
  `).get(venueId) as RecruitmentHoldPolicy | undefined;
  return row ? readRecruitmentHoldPolicy({ ...row }) : null;
}

/** Saves proposed bounds, never grants a hold. Clearing opt-in releases any unbooked grant via the lifecycle trigger. */
export async function setVenueRecruitmentHoldPolicy(venueId: number, policy: RecruitmentHoldPolicy): Promise<boolean> {
  if (!readRecruitmentHoldPolicy({ ...policy })) return false;
  const result = await getDb().prepare(`
    UPDATE venues SET recruitment_hold_minutes = ?, recruitment_hold_max_active = ?,
      recruitment_hold_resale_minutes = ? WHERE id = ?
  `).run(policy.minutes, policy.maxActive, policy.resaleMinutes, venueId);
  return result.changes === 1;
}
