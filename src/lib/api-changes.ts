import crypto from "crypto";
import { seesPersonalData, type ApiScope } from "./api-keys";
import { getDb, withTransaction } from "./db";
import { apiBookingsOf } from "./public-api";
import { findBookingsByIds } from "./store";

/**
 * The change log behind `GET /api/v1/changes` (migration 0380; the team's decision of 23 November 2026): every event the webhooks send
 * (lib/webhooks.ts), in the order they were found, for a device that cannot receive a webhook (a lights controller behind a router).
 *
 * - **The same events.** Each is written here as it is queued for the venue's webhook addresses, with the same `id`, `type` and
 *   `created`, whether or not the venue has an address at all: a venue with a read or occupancy key has its bookings and courts
 *   swept as one with an address does.
 * - **Nothing personal kept.** The log holds a booking's court, times and states (`apiBookingReduced`) and an occupancy's court, times
 *   and kind, never a name, number or email. A read key is given each booking event's booking as the API gives it when it reads (so a
 *   booking erased since names nobody); an occupancy key, what the log holds.
 * - **In order, never a gap.** Rows are written one at a time under one lock, so an id is never committed after a larger one, and a
 *   cursor (`after`) gives exactly the events after it. Kept CHANGES_KEPT_DAYS: a cursor older than that may have missed events
 *   removed since, and is refused (410) with where to start again.
 */

/** How long the log keeps events, and so how old a cursor may be. */
export const CHANGES_KEPT_DAYS = 7;
/** The most events one read gives, and how many when not asked. */
export const MAX_CHANGES = 1000;
export const DEFAULT_CHANGES = 100;

export interface ChangeInput {
  venueId: number;
  type: string;
  /** What an occupancy key is given, and what is kept: nothing personal. */
  reduced: Record<string, unknown>;
  bookingId?: number | null;
  test: boolean;
}

/** One event written to the log: its id and moment, which the webhook addresses are sent too. */
export async function recordChange(input: ChangeInput): Promise<{ eventId: string; created: string }> {
  const eventId = `evt_${crypto.randomBytes(12).toString("hex")}`;
  const created = new Date().toISOString();
  await withTransaction(async () => {
    const db = getDb();
    // One writer at a time, so ids are committed in order and a reader past one never finds a smaller one later.
    await db.prepare("SELECT pg_advisory_xact_lock(hashtext('api-changes'))").get();
    await db
      .prepare("INSERT INTO api_changes (event_id, venue_id, type, booking_id, data, test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?::timestamptz)")
      .run(eventId, input.venueId, input.type, input.bookingId ?? null, JSON.stringify(input.reduced), input.test, created);
  });
  return { eventId, created };
}

/** Events older than the log keeps go (every scheduler tick, with the webhooks). */
export async function purgeChanges(now = new Date()): Promise<number> {
  const done = await getDb().prepare("DELETE FROM api_changes WHERE created_at < ?::timestamptz").run(new Date(now.getTime() - CHANGES_KEPT_DAYS * 86_400_000).toISOString());
  return done.changes;
}

/** A cursor: the last event's position, and when it was given (a cursor is good for CHANGES_KEPT_DAYS from then). */
export function changesCursor(position: number, at: Date): string {
  return Buffer.from(`c1|${position}|${Math.floor(at.getTime() / 1000)}`, "utf8").toString("base64url");
}

export function readChangesCursor(raw: string): { position: number; at: number } | null {
  const m = /^c1\|(\d{1,18})\|(\d{1,12})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  return m ? { position: Number(m[1]), at: Number(m[2]) * 1000 } : null;
}

export type ChangesAnswer =
  | { ok: true; events: Record<string, unknown>[]; next: string; more: boolean }
  | { ok: false; status: 400 | 410; error: string; code: string };

/**
 * The venue's events after `after` (a cursor this gave), oldest first, as its webhooks were sent them; `next` to ask from next time,
 * and `more` when another read would give more at once. Without `after`, no events and the cursor of now: a device reads
 * `/bookings` and `/occupancy` for how things stand, then follows the changes from there.
 */
export async function changesAfter(
  venueId: number,
  scope: ApiScope,
  q: { after?: string | null; limit?: number; courtIds?: number[] | null },
  now = new Date()
): Promise<ChangesAnswer> {
  const db = getDb();
  const limit = Math.max(1, Math.min(MAX_CHANGES, Math.floor(q.limit ?? DEFAULT_CHANGES)));
  if (!q.after) {
    const top = (await db.prepare("SELECT COALESCE(max(id), 0) AS id FROM api_changes").get()) as { id: number | string };
    return { ok: true, events: [], next: changesCursor(Number(top.id), now), more: false };
  }
  const cursor = readChangesCursor(q.after);
  if (!cursor || cursor.at > now.getTime() + 60_000) return { ok: false, status: 400, error: "after must be the next value of an earlier read.", code: "CURSOR_UNKNOWN" };
  if (cursor.at < now.getTime() - CHANGES_KEPT_DAYS * 86_400_000)
    return {
      ok: false,
      status: 410,
      code: "CURSOR_EXPIRED",
      error: `That cursor is more than ${CHANGES_KEPT_DAYS} days old, and events after it may have been removed. Start again from /bookings and /occupancy, then read /changes without after.`,
    };
  const rows = (await db
    .prepare(
      `SELECT id, event_id, type, booking_id, data, test, created_at FROM api_changes WHERE venue_id = ? AND id > ? ORDER BY id LIMIT ?`
    )
    .all(venueId, cursor.position, limit + 1)) as { id: number | string; event_id: string; type: string; booking_id: number | null; data: string; test: boolean; created_at: string | Date }[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  // A read key sees each booking as the API gives it now (one set of queries for the page); an occupancy key, what the log keeps.
  const full = new Map<number, Record<string, unknown>>();
  if (seesPersonalData(scope)) {
    const ids = [...new Set(page.map((r) => r.booking_id).filter((id): id is number => id !== null))];
    const found = await findBookingsByIds(ids);
    const byCode = new Map((await apiBookingsOf(venueId, found)).map((b) => [b.code, b]));
    for (const b of found) {
      const api = byCode.get(b.code);
      if (api) full.set(b.id, api);
    }
  }
  // A gateway's occupancy key (ADR 0106): only its courts' events; the cursor still moves past the others.
  const courts = q.courtIds ? new Set(q.courtIds) : null;
  const shown = courts
    ? page.filter((r) => {
        const data = JSON.parse(r.data) as { booking?: { courtId?: unknown }; occupancy?: { courtId?: unknown } };
        const court = data.booking?.courtId ?? data.occupancy?.courtId;
        return typeof court === "number" && courts.has(court);
      })
    : page;
  const events = shown.map((r) => {
    const data = JSON.parse(r.data) as Record<string, unknown>;
    const booking = r.booking_id !== null ? full.get(r.booking_id) : undefined;
    return {
      id: r.event_id,
      type: r.type,
      created: new Date(r.created_at).toISOString(),
      test: r.test === true,
      data: booking ? { ...data, booking } : data,
    };
  });
  const last = page[page.length - 1];
  return { ok: true, events, next: changesCursor(last ? Number(last.id) : cursor.position, now), more };
}
