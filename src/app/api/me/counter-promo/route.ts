import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject, refusal } from "@/lib/api";
import { issueCounterPromoProof, COUNTER_PROMO_MINUTES } from "@/lib/counter-promo-proof";
import { mayShowVenue, venueIsOpen } from "@/lib/listing";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";
import { getPromoCode } from "@/lib/store";

/** Customer explicitly shares permission to check one first-time code at this venue. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = (await rateLimit(req, "booking")) ?? (await rateLimitSubject("counterLookup", `promo-proof:${user.id}`));
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { venueId, code } = body;
  if (typeof venueId !== "number" || !Number.isSafeInteger(venueId) || venueId <= 0 ||
      typeof code !== "string" || !/^[A-Z0-9-]{3,20}$/i.test(code.trim()))
    return NextResponse.json({ error: "Choose a venue and promo code." }, { status: 400 });
  if (!(await venueIsOpen(venueId)) || !(await mayShowVenue(venueId, req)).show)
    return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  const promo = await getPromoCode(venueId, code);
  if (!promo?.firstTime || promo.status === "void")
    return NextResponse.json({ error: "That is not an available first-time code at this venue." }, { status: 409 });
  const proof = await issueCounterPromoProof(user.id, venueId, code);
  if (!proof) return refusal({ ok: false, error: "Verify your account phone number first.", code: "PROMO_COUNTER_VERIFY" }, 403);
  return NextResponse.json({ proof, minutes: COUNTER_PROMO_MINUTES }, { headers: { "Cache-Control": "no-store" } });
}
