import { getAdminById, roleAt, type Admin } from "./admin-auth";
import { getDb, withTransaction } from "./db";
import { expireRecruitmentGrants } from "./recruitment-release-db";
import { instantOf } from "./interval";

type EndResult = { ok: true; state: "withdrawn" | "declined" | "released" | "alreadyEnded" } | { ok: false; reason: "notFound" | "stale" };
const notFound = (): EndResult => ({ ok: false, reason: "notFound" });
const valid = (id: number) => Number.isInteger(id) && id > 0 && id <= 2147483647;

async function endScoped(requestId: number, scope: "owner_id" | "venue_id", id: number, expectedState?: "pending" | "held"): Promise<EndResult> {
  const db = getDb();
  const row = await db.prepare(`SELECT id, approved_at, request_closed_at, released_at
    FROM group_plan_recruitment_requests WHERE id = ? AND ${scope} = ? FOR UPDATE`).get(requestId, id) as {
    id: number; approved_at: unknown | null; request_closed_at: unknown | null; released_at: unknown | null;
  } | undefined;
  if (!row) return notFound();
  if (row.request_closed_at !== null || row.released_at !== null) return { ok: true, state: "alreadyEnded" };
  // Do not turn a manager\x27s confirmed decline into a release if a second
  // manager granted the hold while the confirmation dialog was open.
  if (expectedState && expectedState !== (row.approved_at === null ? "pending" : "held")) return { ok: false, reason: "stale" };
  if (row.approved_at === null) {
    await db.prepare("UPDATE group_plan_recruitment_requests SET request_closed_at = clock_timestamp(), request_close_reason = ? WHERE id = ?")
      .run(scope === "owner_id" ? "host_withdrew" : "manager_declined", row.id);
    return { ok: true, state: scope === "owner_id" ? "withdrawn" : "declined" };
  }
  await db.prepare(`UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(),
    release_reason = CASE WHEN grant_expires_at <= clock_timestamp() THEN 'expired' ELSE ? END WHERE id = ?`)
    .run(scope === "owner_id" ? "host_withdrew" : "venue_withdrew", row.id);
  return { ok: true, state: "released" };
}

/** The authenticated host only. Releasing never resets the cooldown or creates a payment. */
export async function withdrawRecruitmentRequest(ownerId: number, requestId: number): Promise<EndResult> {
  if (!valid(ownerId) || !valid(requestId)) return notFound();
  return withTransaction(() => endScoped(requestId, "owner_id", ownerId));
}

/** Fresh venue-manager authority, never a desk role, public plan link or arbitrary request ID. */
export async function declineOrReleaseRecruitmentRequest(admin: Admin, venueId: number, requestId: number, expectedState?: "pending" | "held"): Promise<EndResult> {
  if (!valid(venueId) || !valid(requestId) || roleAt(admin, venueId) !== "manager") return notFound();
  return withTransaction(async () => {
    const fresh = await getAdminById(admin.id);
    if (!fresh || roleAt(fresh, venueId) !== "manager") return notFound();
    return endScoped(requestId, "venue_id", venueId, expectedState);
  });
}

/** Each queue item and the existing waitlist offer are committed together.
 * A crash leaves the work due; contention or an unavailable day can be retried.
 * Keep batches bounded. No separate waitlist, message or payment flow. */
export async function passOnRecruitmentReleases(): Promise<void> {
  const { offerSlotPlace, getCourt, courtDay } = await import("./store");
  const db = getDb();
  const due = await db.prepare(`SELECT court_id, slot_date FROM recruitment_freed_court_days
    WHERE next_attempt_at <= clock_timestamp() ORDER BY next_attempt_at, court_id, slot_date LIMIT 100`).all() as { court_id: number; slot_date: string }[];
  for (const item of due) {
    await withTransaction(async () => {
      const locked = await db.prepare(`SELECT court_id FROM recruitment_freed_court_days
        WHERE court_id = ? AND slot_date = ? AND next_attempt_at <= clock_timestamp() FOR UPDATE SKIP LOCKED`).get(item.court_id, item.slot_date);
      if (!locked) return;
      const court = await getCourt(item.court_id);
      let stillWaiting = false;
      if (court) {
        await offerSlotPlace(court.id, item.slot_date);
        const day = await courtDay(court, item.slot_date);
        const waiting = await db.prepare("SELECT start_min FROM waitlist WHERE court_id = ? AND date = ? AND status = 'waiting' AND start_min IS NOT NULL")
          .all(court.id, item.slot_date) as { start_min: number }[];
        stillWaiting = waiting.some(({ start_min }) => instantOf(item.slot_date, start_min, day.zone).getTime() > Date.now());
      }
      if (stillWaiting) {
        await db.prepare(`UPDATE recruitment_freed_court_days SET next_attempt_at = clock_timestamp() + INTERVAL '15 minutes'
          WHERE court_id = ? AND slot_date = ?`).run(item.court_id, item.slot_date);
      } else {
        await db.prepare("DELETE FROM recruitment_freed_court_days WHERE court_id = ? AND slot_date = ?").run(item.court_id, item.slot_date);
      }
    });
  }
}

export async function sweepRecruitmentHoldsAndWaitlist(): Promise<void> {
  await expireRecruitmentGrants();
  await passOnRecruitmentReleases();
  // Retain a real grant's watermark for the full 24-hour cooldown, even if
  // its plan was erased; no need to keep it indefinitely once it is old.
  await getDb().prepare(`DELETE FROM recruitment_grant_account_fences WHERE owner_id IN (
    SELECT owner_id FROM recruitment_grant_account_fences
    WHERE (last_granted_at <= clock_timestamp() - INTERVAL '24 hours' OR last_granted_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM group_plan_recruitment_requests r
        WHERE r.owner_id = recruitment_grant_account_fences.owner_id AND r.approved_at IS NULL
          AND r.request_closed_at IS NULL AND r.request_expires_at > clock_timestamp())
    ORDER BY last_granted_at NULLS FIRST LIMIT 100 FOR UPDATE SKIP LOCKED
  )`).run();
}
