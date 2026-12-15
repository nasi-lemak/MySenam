import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject, refusal } from "@/lib/api";
import { lookUpCounterPromo, readCounterCode } from "@/lib/counter-promo";
import { refuse } from "@/lib/entitlements";
import { forgiveFor, rateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Staff at the counter type or scan a customer's six-digit counter code (lib/counter-promo.ts, ADR 0110): front desk or
 * a manager who may act at the venue. A wrong code gets one answer, whatever is wrong with it, and counts against this
 * account and the venue: five wrong in fifteen minutes locks the account out of looking codes up, twenty the venue's
 * staff together, for the rest of the window. Every lookup counts against the account's hourly allowance. A code found
 * gives the customer's first name and initial and the offer, and lets this member of staff quote and book with it; it
 * is not used until the booking claims it. A lookup found is in the activity log, without the digits.
 *
 * Each lookup is counted as a wrong one before it is made and given back once it is not (S63): lookups sent at once are
 * each counted before any is answered, so a burst gets no more than the five and the twenty.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { venueId } = body;
  if (typeof venueId !== "number" || !Number.isSafeInteger(venueId) || venueId <= 0)
    return NextResponse.json({ error: "Choose a venue." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const account = `admin:${admin.id}`;
  const venue = `venue:${venueId}`;
  const lockedOut = (by: NextResponse) =>
    NextResponse.json({ ...refuse("PROMO_COUNTER_LOCKED") }, { status: 429, headers: { "Retry-After": by.headers.get("Retry-After") ?? "900", "Cache-Control": "no-store" } });
  const accountLocked = await rateLimitSubject("counterPromoFailures", account);
  if (accountLocked) return lockedOut(accountLocked);
  const venueLocked = await rateLimitSubject("counterPromoVenueFailures", venue);
  if (venueLocked) {
    await forgiveFor("counterPromoFailures", account);
    return lockedOut(venueLocked);
  }
  // Not a wrong code after all (none looked up, or one found): the two counts are given back.
  const notWrong = async () => {
    await forgiveFor("counterPromoFailures", account);
    await forgiveFor("counterPromoVenueFailures", venue);
  };
  const limited = await rateLimitSubject("counterPromoLookup", account);
  if (limited) {
    await notWrong();
    return limited;
  }
  const digits = readCounterCode(body.code);
  const found = digits === null ? refuse("PROMO_COUNTER_INVALID") : await lookUpCounterPromo(admin.id, venueId, digits);
  if (!found.ok) {
    if (found.code !== "PROMO_COUNTER_INVALID") await notWrong();
    return refusal(found, found.code === "PROMO_COUNTER_INVALID" ? 404 : 409);
  }
  await notWrong();
  await logAction(admin, {
    venueId,
    action: "promo.counter_lookup",
    detail: `${found.promo.code} for ${found.customer}, on the customer's counter code`,
  });
  return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
}
