import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject, refusal } from "@/lib/api";
import { BRAND } from "@/lib/brand-colours";
import { cancelCounterPromo, COUNTER_PROMO_MINUTES, counterPromoStatus, issueCounterPromo } from "@/lib/counter-promo";
import { mayShowVenue, venueIsOpen } from "@/lib/listing";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";
import { COUNTER_OFFER_QR_PREFIX } from "@/lib/scan-code";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function readVenue(value: unknown): number | null {
  const n = typeof value === "string" && /^\d{1,12}$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * A signed-in customer's counter code for a first-time offer (lib/counter-promo.ts, ADR 0110): six digits and a QR code
 * of them, good for ten minutes at this venue, for this code, on the account's verified number. A new one replaces the
 * last. The digits are in this answer only; they are never kept, logged or put in an address.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = (await rateLimit(req, "booking")) ?? (await rateLimitSubject("counterPromoIssue", `account:${user.id}`));
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const venueId = readVenue(body.venueId);
  const { code } = body;
  if (venueId === null || typeof code !== "string" || !/^[A-Z0-9-]{3,20}$/i.test(code.trim()))
    return NextResponse.json({ error: "Choose a venue and promo code." }, { status: 400 });
  if (!(await venueIsOpen(venueId)) || !(await mayShowVenue(venueId, req)).show)
    return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  const issued = await issueCounterPromo(user.id, venueId, code);
  if (!issued.ok) return refusal(issued, issued.code === "PROMO_COUNTER_VERIFY" ? 403 : 409);
  // The QR code carries the six digits, tagged as a counter code, and nothing else: no address, no token that works
  // anywhere without the venue's staff signed in.
  const qr = await QRCode.toString(`${COUNTER_OFFER_QR_PREFIX}${issued.code}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: BRAND.ink, light: BRAND.white } });
  return NextResponse.json(
    { code: issued.code, promoCode: issued.promoCode, seconds: COUNTER_PROMO_MINUTES * 60, minutes: COUNTER_PROMO_MINUTES, qr },
    { headers: NO_STORE }
  );
}

/** Where the customer's latest code here stands (good, with the seconds left; used; or neither), for their card. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const venueId = readVenue(req.nextUrl.searchParams.get("venueId"));
  if (venueId === null) return NextResponse.json({ error: "Choose a venue." }, { status: 400 });
  return NextResponse.json(await counterPromoStatus(user.id, venueId), { headers: NO_STORE });
}

/** The customer cancels their code here. Never rate-limited: withdrawing a permission is always possible. */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const venueId = readVenue(req.nextUrl.searchParams.get("venueId"));
  if (venueId === null) return NextResponse.json({ error: "Choose a venue." }, { status: 400 });
  return NextResponse.json({ cancelled: await cancelCounterPromo(user.id, venueId) }, { headers: NO_STORE });
}
