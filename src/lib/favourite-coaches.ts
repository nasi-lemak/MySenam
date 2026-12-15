import { getDb } from "./db";
import { findCoaches, type PublicCoach } from "./coach-finder";

export const MAX_FAVOURITE_COACHES = 50;
type Saved = { coach_id: number; created_at: string };
export type CoachBookmark = { id: number; coach: PublicCoach | null };
type Result = { ok: true } | { ok: false; status: 404 | 409; error: string };

/** Re-read public visibility and whether a named coach can be chosen on every visit.
 * A retired/hidden coach stays removable but no longer exposes its details. */
export async function favouriteCoaches(userId: number): Promise<CoachBookmark[]> {
  const rows = (await getDb().prepare("SELECT coach_id FROM favourite_coaches WHERE user_id = ? ORDER BY created_at DESC, coach_id DESC").all(userId)) as { coach_id: number }[];
  if (!rows.length) return [];
  const { coaches } = await findCoaches({ coachIds: rows.map((r) => r.coach_id) }, 0, MAX_FAVOURITE_COACHES);
  const byId = new Map(coaches.filter((c) => !c.venueAssigns).map((c) => [c.id, c]));
  return rows.map((r) => ({ id: r.coach_id, coach: byId.get(r.coach_id) ?? null }));
}

export async function saveFavouriteCoach(userId: number, coachId: number): Promise<Result> {
  const db = getDb();
  return db.transaction(async (): Promise<Result> => {
    const { coaches } = await findCoaches({ coachIds: [coachId] }, 0, 1);
    if (!coaches.some((c) => c.id === coachId && !c.venueAssigns)) return { ok: false, status: 404, error: "Coach not found." };
    const already = await db.prepare("SELECT 1 FROM favourite_coaches WHERE user_id = ? AND coach_id = ?").get(userId, coachId);
    if (already) return { ok: true };
    const row = (await db.prepare("SELECT COUNT(*)::int AS n FROM favourite_coaches WHERE user_id = ?").get(userId)) as { n: number };
    if (row.n >= MAX_FAVOURITE_COACHES) return { ok: false, status: 409, error: "Too many saved coaches." };
    await db.prepare("INSERT INTO favourite_coaches (user_id, coach_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(userId, coachId);
    return { ok: true };
  })();
}
export async function removeFavouriteCoach(userId: number, coachId: number): Promise<void> {
  await getDb().prepare("DELETE FROM favourite_coaches WHERE user_id = ? AND coach_id = ?").run(userId, coachId);
}
/** Export the account's own reference and timestamp, even after the listing becomes hidden. */
export async function favouriteCoachesExport(userId: number): Promise<Saved[]> {
  return (await getDb().prepare("SELECT coach_id, created_at FROM favourite_coaches WHERE user_id = ? ORDER BY created_at, coach_id").all(userId)) as Saved[];
}
