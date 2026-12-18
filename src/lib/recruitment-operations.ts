import { getDb } from "./db";

/** Read the shared operator pause, failing closed if its singleton is lost.
 * Admissions call this FIRST under their transaction, taking a compatible
 * shared lock until commit. A pause waits for those and fences later ones. */
export async function recruitmentAdmissionsPaused(lock = false): Promise<boolean> {
  const row = await getDb().prepare(`SELECT paused FROM recruitment_operations WHERE singleton${lock ? " FOR SHARE" : ""}`).get() as { paused: boolean } | undefined;
  return row?.paused !== false;
}
