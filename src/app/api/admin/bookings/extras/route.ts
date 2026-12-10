import { NextRequest, NextResponse } from "next/server";
import { denyBookingVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject, refusal } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { asStaff } from "@/lib/acting-staff";
import { addExtras, collectAddonPurchase, extrasState, purchaseById, removeAddonPurchase } from "@/lib/addon-purchases";
import { readChosen } from "@/lib/addons";
import { money } from "@/lib/region";
import { findBookingByCode, getVenueIdForBookingCode } from "@/lib/store";
import { COUNTER_METHODS, PAID_VIA_LABELS, type CounterMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

/** The booking and its venue, where this member of staff works there: else the answer to give. */
async function bookingOf(admin: Parameters<typeof denyBookingVenue>[0], code: unknown): Promise<{ id: number; code: string; venueId: number } | NextResponse> {
  if (typeof code !== "string" || code.trim() === "") return NextResponse.json({ error: "code is required." }, { status: 400 });
  const b = await findBookingByCode(code.trim());
  const id = b ? await getVenueIdForBookingCode(b.code) : null;
  if (!b || id === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  return denyBookingVenue(admin, id) ?? { id: b.id, code: b.code, venueId: id };
}

/**
 * `?code=`: extras for a booking at the counter (lib/addon-purchases.ts): what the venue offers for its hours, with how
 * many are left, and every purchase added after it was made, owed or paid, whoever added it.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const b = await bookingOf(admin, req.nextUrl.searchParams.get("code"));
  if (b instanceof NextResponse) return b;
  return NextResponse.json(await extrasState(b.id, "all", true));
}

/**
 * The desk at the counter, on any booking not yet ended (front desk and managers; logged):
 * - `{ code, chosen, via }`: add extras to it, taken at once by the counter method staff chose (`via`: required where
 *   there is something to take, never assumed), on a receipt of its own (`booking.extras_added`).
 * - `{ code, action: "collect", purchaseId, via }`: take extras the customer or a player added and still owes
 *   (`booking.extras_paid`).
 * - `{ code, action: "remove", purchaseId }`: take off extras added and not paid (`booking.extras_removed`).
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const via = body.via;
  if (via !== undefined && via !== null && !COUNTER_METHODS.includes(via as CounterMethod))
    return NextResponse.json({ error: `via must be one of ${COUNTER_METHODS.join(", ")}.`, code: "XA_METHOD", vars: { methods: COUNTER_METHODS.join(", ") } }, { status: 400 });
  const b = await bookingOf(admin, body.code);
  if (b instanceof NextResponse) return b;
  const staff = { id: admin.id, name: admin.name };
  const taken = (amount: number) => (amount > 0 && typeof via === "string" ? `, taken by ${PAID_VIA_LABELS[via as CounterMethod]}` : "");

  if (body.action === "collect" || body.action === "remove") {
    const purchase = Number.isInteger(body.purchaseId) ? await purchaseById(body.purchaseId as number) : null;
    if (!purchase || purchase.bookingId !== b.id) return NextResponse.json({ error: "Not found.", code: "XA_NOT_FOUND" }, { status: 404 });
    if (body.action === "remove") {
      const removed = await removeAddonPurchase(purchase.id, { kind: "desk", venueId: b.venueId });
      if (!removed.ok) return refusal(removed, removed.status);
      await logAction(admin, { venueId: b.venueId, action: "booking.extras_removed", bookingCode: b.code, detail: `Extras added after booking taken off, ${money(purchase.amount)} no longer owed` });
      return NextResponse.json({ removed: true, state: await extrasState(b.id, "all", true) });
    }
    const collected = await asStaff(admin, () => collectAddonPurchase(purchase.id, b.venueId, via, staff));
    if (!collected.ok) return refusal(collected, collected.status);
    await logAction(admin, {
      venueId: b.venueId,
      action: "booking.extras_paid",
      bookingCode: b.code,
      detail: `Extras added after booking, ${money(collected.purchase.amount)}${taken(collected.purchase.amount)}${collected.purchase.receipt ? ` on receipt ${collected.purchase.receipt}` : ""}`,
    });
    return NextResponse.json({ purchase: collected.purchase, state: await extrasState(b.id, "all", true) });
  }
  if (body.action !== undefined && body.action !== "add") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const chosen = readChosen(body.chosen);
  if (chosen === null) return NextResponse.json({ error: "chosen must be [{ addonId, quantity }].", code: "ADDON_QUANTITY", vars: { max: 20 } }, { status: 400 });
  // Who took the money is kept with its receipt (lib/acting-staff.ts), as for every sale at the counter.
  const added = await asStaff(admin, () => addExtras(b.id, chosen, { kind: "desk", via: typeof via === "string" ? (via as CounterMethod) : null, staff }));
  if (!added.ok) return refusal(added, added.status);
  const p = added.purchase;
  await logAction(admin, {
    venueId: b.venueId,
    action: "booking.extras_added",
    bookingCode: b.code,
    detail: `${p.lines.map((l) => `${l.quantity} × ${l.name}`).join(", ")}, ${money(p.amount)}${taken(p.amount)}${p.receipt ? ` on receipt ${p.receipt}` : ""}`,
  });
  return NextResponse.json({ purchase: p, state: await extrasState(b.id, "all", true) });
}
