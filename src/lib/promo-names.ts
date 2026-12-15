import { getDb } from "./db";

/**
 * Promo codes set aside at a venue by migration 0413 (B163, B223; the owner's decision D15 of 15 December 2026;
 * docs/features/pricing.md#promo-codes). Where two codes already shared a name at one venue before names were reserved,
 * that venue's name stayed with the code its customers were already given (its own, else the oldest); the other still
 * names the venue but is not the one found there. Migration 0506 recorded each pair (`promo_name_reconciliations`);
 * this reads those still in force, for the staff list of codes: the set-aside code still covers the venue and another
 * code holds the name there now. Read only: nothing here changes a code, a branch or a use.
 */
export interface SetAsideName {
  /** The venue where the code is set aside, and its name. */
  venueId: number;
  venueName: string;
  code: string;
  /** The code set aside there, and the venue that made it. */
  setAsidePromoId: number;
  setAsideFrom: number;
  /** The code a customer typing the name is given there now. */
  keptPromoId: number;
  /** Bookings at that venue that had used the set-aside code when migration 0506 recorded it: they keep their discount. */
  usesThere: number;
  recordedAt: string;
}

/** The set-aside codes a staff list of `venueId`'s codes shows: those set aside at it, and its own set aside at a branch. */
export async function setAsideNames(venueId: number): Promise<SetAsideName[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT r.venue_id, v.name AS venue_name, r.code, r.set_aside_promo_id, s.venue_id AS set_aside_from,
              n.promo_id AS kept_promo_id, r.set_aside_uses, r.recorded_at
         FROM promo_name_reconciliations r
         JOIN venues v ON v.id = r.venue_id
         JOIN promo_codes s ON s.id = r.set_aside_promo_id
         JOIN promo_venue_names n ON n.venue_id = r.venue_id AND n.code = r.code AND n.promo_id <> r.set_aside_promo_id
        WHERE (r.venue_id = ? OR s.venue_id = ?)
          AND (s.venue_id = r.venue_id OR EXISTS (SELECT 1 FROM promo_code_branches b WHERE b.promo_id = s.id AND b.venue_id = r.venue_id))
        ORDER BY r.code, r.venue_id, r.set_aside_promo_id`
    )
    .all(venueId, venueId)) as {
    venue_id: number; venue_name: string; code: string; set_aside_promo_id: number; set_aside_from: number;
    kept_promo_id: number; set_aside_uses: number; recorded_at: string | Date;
  }[];
  return rows.map((r) => ({
    venueId: r.venue_id,
    venueName: r.venue_name,
    code: r.code,
    setAsidePromoId: r.set_aside_promo_id,
    setAsideFrom: r.set_aside_from,
    keptPromoId: r.kept_promo_id,
    usesThere: Number(r.set_aside_uses),
    recordedAt: (r.recorded_at instanceof Date ? r.recorded_at : new Date(r.recorded_at)).toISOString(),
  }));
}
