import { getDb } from "./db";
import { phoneKey } from "./phone";
import { phoneNumber } from "./phone-check";
import { seal, unseal } from "./secrets";
import { listPromoCodes } from "./store";
import { todayISO } from "./time";

const PURPOSE = "counter-first-time-promo-v1";
export const COUNTER_PROMO_MINUTES = 10;

interface Proof {
  purpose: typeof PURPOSE;
  userId: number;
  venueId: number;
  code: string;
  phone: string;
  expires: number;
}

const normalCode = (code: string) => code.trim().toUpperCase();

/** Only the account's current, verified number qualifies. No marketplace account lookup by staff. */
async function verifiedNumber(userId: number): Promise<string | null> {
  const row = await getDb().prepare("SELECT phone, verified_phone, phone_verified_at FROM users WHERE id = ?").get(userId) as
    { phone: string; verified_phone: string | null; phone_verified_at: string | null } | undefined;
  if (!row?.phone || !row.phone_verified_at || !row.verified_phone || phoneNumber(row.phone) !== row.verified_phone) return null;
  return phoneKey(row.phone) || null;
}

/** A bearer authorization for this one purpose, venue, code and current number. Encrypted, not a sign-in. */
export async function issueCounterPromoProof(userId: number, venueId: number, code: string, now = Date.now()): Promise<string | null> {
  const phone = await verifiedNumber(userId);
  if (!phone || !Number.isSafeInteger(venueId) || venueId <= 0 || !/^[A-Z0-9-]{3,20}$/.test(normalCode(code))) return null;
  const proof: Proof = { purpose: PURPOSE, userId, venueId, code: normalCode(code), phone, expires: now + COUNTER_PROMO_MINUTES * 60_000 };
  return seal(JSON.stringify(proof));
}

/** Resolve the proof only in an authorized counter route; verify again when claiming the code.
 * Returns an account id solely for promo eligibility, never for booking ownership or payment.
 */
export async function counterPromoUser(token: unknown, venueId: number, code: string, phone: string, now = Date.now()): Promise<number | null> {
  if (typeof token !== "string" || token.length > 1024 || token.length < 32) return null;
  const plain = unseal(token);
  if (!plain) return null;
  let proof: Partial<Proof>;
  try { proof = JSON.parse(plain) as Partial<Proof>; } catch { return null; }
  if (!proof || proof.purpose !== PURPOSE || !Number.isSafeInteger(proof.userId) || (proof.userId ?? 0) <= 0 ||
      proof.venueId !== venueId || proof.code !== normalCode(code) || !proof.phone || proof.phone !== phoneKey(phone) ||
      typeof proof.expires !== "number" || !Number.isSafeInteger(proof.expires) || proof.expires <= now ||
      proof.expires > now + COUNTER_PROMO_MINUTES * 60_000) return null;
  return (await verifiedNumber(proof.userId!)) === proof.phone ? proof.userId! : null;
}

/**
 * Whether the venue's page offers the counter permission at all: only where a first-time code is good there now (its own,
 * or a branch's that names it), so a page with none to share does not ask a signed-in customer to share anything.
 */
export async function offersCounterPromoProof(venueId: number, today = todayISO()): Promise<boolean> {
  return (await listPromoCodes(venueId)).some((p) => p.firstTime === true && p.status === "active" && p.validTo >= today);
}
