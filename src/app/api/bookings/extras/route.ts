import { NextRequest, NextResponse } from "next/server";
import { jsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { addExtras, extrasState, playerPlace, purchaseById, removeAddonPurchase } from "@/lib/addon-purchases";
import { readChosen } from "@/lib/addons";
import { startAddonPayment } from "@/lib/payments";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { findBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Extras added after booking (lib/addon-purchases.ts), by the booking's customer (`code` and `phone`, as My Booking has
 * them) or by a signed-in player in an open game on it, for themselves (`gameId`).
 *
 * `GET ?code=` with the phone in `X-Booking-Phone` (lib/booking-phone.ts, never the address), or `?gameId=` → what the venue offers for the booking's hours (rentals with how many are left),
 * what this buyer added already (owed or paid, with the receipt), whether more may be added (`open`: until the booking
 * starts) and whether it is paid online (`payOnline`).
 */
type Who = { bookingId: number; whose: "customer" | { gamePlayerId: number }; userId: number | null; email: string | null };

async function whoIs(req: NextRequest, q: { code?: unknown; phone?: unknown; gameId?: unknown; token?: unknown }): Promise<Who | NextResponse> {
  if (q.gameId !== undefined && q.gameId !== null && q.gameId !== "") {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    const place = await playerPlace(Number(q.gameId), user.id);
    if (!place) return NextResponse.json({ error: "You are not in that game.", code: "XA_NOT_IN_GAME" }, { status: 404 });
    return { bookingId: place.bookingId, whose: { gamePlayerId: place.gamePlayerId }, userId: user.id, email: user.email ?? null };
  }
  if (typeof q.code !== "string" || typeof q.phone !== "string" || !q.code.trim() || !q.phone.trim())
    return NextResponse.json({ error: "code and phone, or gameId, are required." }, { status: 400 });
  const booking = await findBooking(q.code, q.phone);
  if (!booking) return NextResponse.json({ error: "Booking not found. Check the code and phone number.", code: "BOOKING_NOT_FOUND" }, { status: 404 });
  if (!(await mayManageBooking(req, booking, q.token))) return managementRequired();
  return { bookingId: booking.id, whose: "customer", userId: null, email: booking.email ?? null };
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const who = await whoIs(req, { code: q.get("code") ?? undefined, phone: bookingPhone(req) ?? undefined, gameId: q.get("gameId") ?? undefined });
  if (who instanceof NextResponse) return who;
  const state = await extrasState(who.bookingId, who.whose);
  if (!state) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  return NextResponse.json(state, { headers: PRIVATE_ANSWER });
}

/**
 * `{ code, phone } | { gameId }` with:
 * - `chosen: [{ addonId, quantity }]` (no `action`, or "add"): add them, checked as at booking; owed until paid.
 * - `action: "pay", purchaseId`: a payment page for exactly what one owes, where the venue takes payment online
 *   (answers `{ url }`; paid when the gateway says so). Elsewhere it is paid at the counter.
 * - `action: "remove", purchaseId`: take off extras added and not yet paid, before the booking starts.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const action = body.action ?? "add";
  const limited = await rateLimit(req, action === "pay" ? "payment" : "booking");
  if (limited) return limited;
  const who = await whoIs(req, body);
  if (who instanceof NextResponse) return who;

  if (action === "pay" || action === "remove") {
    const purchase = Number.isInteger(body.purchaseId) ? await purchaseById(body.purchaseId as number) : null;
    const theirs =
      purchase &&
      purchase.bookingId === who.bookingId &&
      (who.whose === "customer" ? purchase.gamePlayerId === null : purchase.gamePlayerId === who.whose.gamePlayerId);
    if (!purchase || !theirs) return NextResponse.json({ error: "Not found.", code: "XA_NOT_FOUND" }, { status: 404 });
    if (action === "remove") {
      const removed = await removeAddonPurchase(purchase.id, who.whose === "customer" ? { kind: "customer", bookingId: who.bookingId } : { kind: "player", userId: who.userId! });
      if (!removed.ok) return refusal(removed, removed.status);
      return NextResponse.json({ removed: true, state: await extrasState(who.bookingId, who.whose) });
    }
    const paying = await startAddonPayment(purchase.id, { email: who.email });
    if (!paying.ok)
      return NextResponse.json(
        { error: paying.error, ...(paying.code ? { code: paying.code } : {}), ...(paying.vars ? { vars: paying.vars } : {}) },
        { status: paying.status }
      );
    return NextResponse.json({ url: paying.url, amount: paying.amount, reused: paying.reused });
  }
  if (action !== "add") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const chosen = readChosen(body.chosen);
  if (chosen === null) return NextResponse.json({ error: "chosen must be [{ addonId, quantity }].", code: "ADDON_QUANTITY", vars: { max: 20 } }, { status: 400 });
  const added = await addExtras(who.bookingId, chosen, who.whose === "customer" ? { kind: "customer" } : { kind: "player", userId: who.userId! });
  if (!added.ok) return refusal(added, added.status);
  return NextResponse.json({ purchase: added.purchase, state: await extrasState(who.bookingId, who.whose) });
}
