import { getDb } from "./db";

/** Public to the booking's authorised customer only. Null limits mean unlimited. */
export interface RescheduleAllowance {
  maxCustomerChanges: number | null;
  remainingChanges: number | null;
  latestDate: string | null;
}

export interface ReschedulePolicy {
  maxCustomerChanges: number | null;
  maxPostponementDays: number | null;
}

export async function venueReschedulePolicy(venueId: number): Promise<ReschedulePolicy> {
  const row = (await getDb().prepare("SELECT reschedule_max_changes, reschedule_max_postponement_days FROM venues WHERE id = ?").get(venueId)) as
    | { reschedule_max_changes: number | null; reschedule_max_postponement_days: number | null }
    | undefined;
  return { maxCustomerChanges: row?.reschedule_max_changes ?? null, maxPostponementDays: row?.reschedule_max_postponement_days ?? null };
}

/** Null is unlimited; zero changes means contact staff. Settings apply only to new booking snapshots. */
export function parseReschedulePolicy(input: Record<string, unknown>): ReschedulePolicy | null {
  const { maxCustomerChanges, maxPostponementDays } = input;
  const valid = (value: unknown, maximum: number): value is number | null =>
    value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maximum);
  if (!valid(maxCustomerChanges, 20) || !valid(maxPostponementDays, 365)) return null;
  return { maxCustomerChanges, maxPostponementDays };
}

export async function setVenueReschedulePolicy(venueId: number, policy: ReschedulePolicy): Promise<void> {
  await getDb().prepare("UPDATE venues SET reschedule_max_changes = ?, reschedule_max_postponement_days = ? WHERE id = ?")
    .run(policy.maxCustomerChanges, policy.maxPostponementDays, venueId);
}
