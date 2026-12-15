import crypto from "crypto";
import { getDb, isUniqueViolation, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { phoneKey } from "./phone";
import { phoneNumber } from "./phone-check";
import { readCounterCode } from "./scan-code";

export { readCounterCode };
import { keyedHash } from "./secrets";
import { firstTimeRefusal, getPromoCode, listPromoCodes, promoById } from "./store";
import { todayISO } from "./time";
import type { PromoKind, Refusal } from "./types";

/**
 * A first-time promo code at the counter, with the customer's permission (ADR 0110;
 * docs/features/pricing.md#first-time-codes, B162 as fixed).
 *
 * A signed-in customer whose current number is verified asks, on the venue's page, for a **counter code**: six digits
 * and a QR code of them, good for ten minutes. The digits are only a short-lived way to find a permission kept here
 * (`counter_promo_permissions`, migration 0480), never the authorisation: the permission is bound to the venue, the
 * account, the promo code and the account's verified number, and is used only by staff who may act at that venue and
 * have looked it up (`counter_promo_lookups`). The digits are stored as a keyed hash under the install's key, unique
 * among the venue's open permissions; a new code ends the account's last one at that venue.
 *
 * Looking a code up (`lookUpCounterPromo`) and quoting with it (`counterPromoUse`) change nothing. The code is used up
 * only by the booking, in the promo claim's own transaction (`consumeCounterPromo`, called from lib/store.ts
 * `applyPromo`), by a conditional update of its row, so two desks with the same code book once between them. A booking
 * discarded before it stood is deleted, which sets the permission's booking back to none (ON DELETE SET NULL): usable
 * again until it expires. It never ties the booking to the account or opens its wallet, passes or records.
 */

export const COUNTER_PROMO_MINUTES = 10;
const MINUTE = 60_000;
const HASH_PURPOSE = "counter-promo";

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (value: unknown) => new Date(value as string).getTime();
const hashOf = (venueId: number, digits: string) => keyedHash(HASH_PURPOSE, `${venueId}:${digits}`);

/** "Aisyah K.": a first name and the initial of the last, all staff are shown of the customer. */
export function firstNameAndInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return last ? `${parts[0]} ${Array.from(last)[0]!.toUpperCase()}.` : parts[0]!;
}

/** Only the account's current, verified number qualifies, as its phone key; null otherwise. */
async function verifiedNumber(userId: number): Promise<string | null> {
  const row = (await getDb().prepare("SELECT phone, verified_phone, phone_verified_at FROM users WHERE id = ?").get(userId)) as
    | { phone: string; verified_phone: string | null; phone_verified_at: string | null }
    | undefined;
  if (!row?.phone || !row.phone_verified_at || !row.verified_phone || phoneNumber(row.phone) !== row.verified_phone) return null;
  return phoneKey(row.phone) || null;
}

export type IssueResult = { ok: true; code: string; expiresAt: number; promoCode: string } | Refusal;

/**
 * A new counter code for this account, venue and first-time promo code, ending the account's last one at the venue
 * (regenerating stops the old code working). Refused where the code is no first-time code good here, the offer has
 * ended, the account's number is not verified, or the account has had its first booking here already.
 */
export async function issueCounterPromo(userId: number, venueId: number, code: string, now = Date.now()): Promise<IssueResult> {
  if (!Number.isSafeInteger(venueId) || venueId <= 0 || !/^[A-Z0-9-]{3,20}$/i.test(code.trim())) return refuse("PROMO_COUNTER_OFFER");
  const promo = await getPromoCode(venueId, code);
  if (!promo?.firstTime || promo.status === "void") return refuse("PROMO_COUNTER_OFFER");
  if (promo.unusableReason) return refuse("PROMO_COUNTER_OFFER_ENDED");
  const phone = await verifiedNumber(userId);
  if (!phone) return refuse("PROMO_COUNTER_VERIFY");
  const notFirst = await firstTimeRefusal(promo, { userId, phone });
  if (notFirst) return notFirst;
  const expiresAt = now + COUNTER_PROMO_MINUTES * MINUTE;
  // A code another open permission at the venue holds is drawn again (the unique index decides between two at once).
  for (let attempt = 0; attempt < 8; attempt++) {
    const digits = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      await withTransaction(async () => {
        const db = getDb();
        // One request at a time for the account: two "new code" taps leave one code open.
        await db.prepare("SELECT id FROM users WHERE id = ? FOR UPDATE").get(userId);
        await db
          .prepare("UPDATE counter_promo_permissions SET ended_at = ?, ended_reason = 'expired' WHERE venue_id = ? AND ended_at IS NULL AND expires_at <= ?")
          .run(iso(now), venueId, iso(now));
        await db
          .prepare("UPDATE counter_promo_permissions SET ended_at = ?, ended_reason = 'replaced' WHERE user_id = ? AND venue_id = ? AND ended_at IS NULL")
          .run(iso(now), userId, venueId);
        await db
          .prepare("INSERT INTO counter_promo_permissions (venue_id, user_id, promo_id, phone_key, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(venueId, userId, promo.id, phone, hashOf(venueId, digits), iso(now), iso(expiresAt));
      });
      return { ok: true, code: digits, expiresAt, promoCode: promo.code };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error("Could not draw a free counter code.");
}

/** The customer cancels their open code at this venue: nobody can use it after. Never limited. */
export async function cancelCounterPromo(userId: number, venueId: number, now = Date.now()): Promise<boolean> {
  const done = await getDb()
    .prepare("UPDATE counter_promo_permissions SET ended_at = ?, ended_reason = 'cancelled' WHERE user_id = ? AND venue_id = ? AND ended_at IS NULL AND booking_id IS NULL")
    .run(iso(now), userId, venueId);
  return done.changes > 0;
}

export type CounterPromoStatus = { state: "active"; secondsLeft: number; promoCode: string } | { state: "used" } | { state: "none" };

/** Where the customer's latest code at this venue stands, for their card: still good (never the digits), used, or neither. */
export async function counterPromoStatus(userId: number, venueId: number, now = Date.now()): Promise<CounterPromoStatus> {
  const row = (await getDb()
    .prepare(
      `SELECT p.expires_at, p.ended_at, p.booking_id, c.code FROM counter_promo_permissions p JOIN promo_codes c ON c.id = p.promo_id
        WHERE p.user_id = ? AND p.venue_id = ? ORDER BY p.id DESC LIMIT 1`
    )
    .get(userId, venueId)) as { expires_at: unknown; ended_at: unknown; booking_id: number | null; code: string } | undefined;
  if (!row) return { state: "none" };
  if (row.booking_id !== null) return { state: "used" };
  if (row.ended_at !== null || ms(row.expires_at) <= now) return { state: "none" };
  return { state: "active", secondsLeft: Math.ceil((ms(row.expires_at) - now) / 1000), promoCode: row.code };
}

interface PermissionRow {
  id: number;
  venue_id: number;
  user_id: number;
  promo_id: number;
  phone_key: string;
  expires_at: unknown;
  ended_at: unknown;
  booking_id: number | null;
}

export type LookupResult =
  | {
      ok: true;
      permissionId: number;
      /** First name and initial: all of the customer staff are shown. */
      customer: string;
      promo: { code: string; description: string; kind: PromoKind; value: number };
      secondsLeft: number;
    }
  | Refusal;

/**
 * Staff at the venue type or scan a counter code. A code no open or recent permission at this venue holds (or another
 * venue's) gets the one answer (`PROMO_COUNTER_INVALID`), whatever is wrong with it; one found says whether it has
 * expired or was replaced, was used, or its offer has ended, and otherwise who it is for (first name and initial) and
 * the offer, recording that this member of staff looked it up, which is what lets them quote and book with it. Changes
 * nothing else: the code is not used until a booking claims it. The caller checks the member of staff may act at the
 * venue, counts the attempt and writes the activity log.
 */
export async function lookUpCounterPromo(adminId: number, venueId: number, digits: string, now = Date.now()): Promise<LookupResult> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT p.id, p.venue_id, p.user_id, p.promo_id, p.phone_key, p.expires_at, p.ended_at, p.booking_id, u.name
         FROM counter_promo_permissions p JOIN users u ON u.id = p.user_id
        WHERE p.venue_id = ? AND p.code_hash = ? ORDER BY (p.ended_at IS NULL) DESC, p.id DESC LIMIT 1`
    )
    .get(venueId, hashOf(venueId, digits))) as (PermissionRow & { name: string }) | undefined;
  if (!row) return refuse("PROMO_COUNTER_INVALID");
  if (row.booking_id !== null) return refuse("PROMO_COUNTER_USED");
  if (row.ended_at !== null || ms(row.expires_at) <= now) return refuse("PROMO_COUNTER_EXPIRED");
  // The account's number changed or lost its check since: as if no code.
  if ((await verifiedNumber(row.user_id)) !== row.phone_key) return refuse("PROMO_COUNTER_INVALID");
  const promo = await promoById(row.promo_id);
  if (!promo || promo.unusableReason) return refuse("PROMO_COUNTER_OFFER_ENDED");
  const notFirst = await firstTimeRefusal(promo, { userId: row.user_id, phone: row.phone_key });
  if (notFirst) return notFirst;
  await db
    .prepare("INSERT INTO counter_promo_lookups (permission_id, admin_id, looked_up_at) VALUES (?, ?, ?) ON CONFLICT (permission_id, admin_id) DO UPDATE SET looked_up_at = EXCLUDED.looked_up_at")
    .run(row.id, adminId, iso(now));
  return {
    ok: true,
    permissionId: row.id,
    customer: firstNameAndInitial(row.name),
    promo: { code: promo.code, description: promo.description, kind: promo.kind, value: promo.value },
    secondsLeft: Math.ceil((ms(row.expires_at) - now) / 1000),
  };
}

/** A permission's id as a quote or booking carries it, or null. */
export function readPermissionId(value: unknown): number | null {
  const n = typeof value === "string" && /^\d{1,12}$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type CounterUse = { ok: true; userId: number; permissionId: number } | Refusal;

/**
 * Whether this member of staff may use this permission on a booking at this venue with this promo code and number,
 * and for which account (solely for the first-time check, never the booking's owner). Read only: a quote asks it, and
 * the claim asks it again in its transaction before it uses the permission up.
 */
export async function counterPromoUse(input: { permissionId: unknown; adminId: number; venueId: number; promoCode: string; phone: string; now?: number }): Promise<CounterUse> {
  const now = input.now ?? Date.now();
  const id = readPermissionId(input.permissionId);
  if (id === null) return refuse("PROMO_COUNTER_PROOF");
  const row = (await getDb()
    .prepare(
      `SELECT p.id, p.venue_id, p.user_id, p.promo_id, p.phone_key, p.expires_at, p.ended_at, p.booking_id
         FROM counter_promo_permissions p JOIN counter_promo_lookups l ON l.permission_id = p.id AND l.admin_id = ?
        WHERE p.id = ? AND p.venue_id = ?`
    )
    .get(input.adminId, id, input.venueId)) as PermissionRow | undefined;
  if (!row) return refuse("PROMO_COUNTER_PROOF");
  if (row.booking_id !== null) return refuse("PROMO_COUNTER_USED");
  if (row.ended_at !== null || ms(row.expires_at) <= now) return refuse("PROMO_COUNTER_EXPIRED");
  const promo = await getPromoCode(input.venueId, input.promoCode);
  if (!promo || promo.id !== Number(row.promo_id)) return refuse("PROMO_COUNTER_PROOF");
  if (phoneKey(input.phone) !== row.phone_key) return refuse("PROMO_COUNTER_PHONE");
  if ((await verifiedNumber(row.user_id)) !== row.phone_key) return refuse("PROMO_COUNTER_PROOF");
  return { ok: true, userId: row.user_id, permissionId: row.id };
}

/**
 * Use the permission up on this booking, inside the promo claim's transaction: only while it is open, unused and in
 * time, so of two bookings at once one takes it. False where it could not be.
 */
export async function consumeCounterPromo(permissionId: number, bookingId: number, now = Date.now()): Promise<boolean> {
  const done = await getDb()
    .prepare(
      "UPDATE counter_promo_permissions SET booking_id = ?, used_at = ? WHERE id = ? AND ended_at IS NULL AND booking_id IS NULL AND expires_at > ?"
    )
    .run(bookingId, iso(now), permissionId, iso(now));
  return done.changes === 1;
}

/**
 * Whether the venue's page offers a counter code at all: only where a first-time code is good there now (its own, or a
 * branch's that names it), so a page with none to share does not ask a signed-in customer to share anything.
 */
export async function offersCounterPromo(venueId: number, today = todayISO()): Promise<boolean> {
  return (await listPromoCodes(venueId)).some((p) => p.firstTime === true && p.status === "active" && p.validTo >= today);
}
