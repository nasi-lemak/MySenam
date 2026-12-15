import { NextRequest, NextResponse } from "next/server";
import { denyBookingVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { reissueAtDesk } from "@/lib/booking-recovery";
import { tickOutbox } from "@/lib/notify";
import { findBookingByCode, getVenueIdForBookingCode } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * The counter giving a customer their booking's link again, once staff have checked it is them (lib/booking-recovery.ts
 * `reissueAtDesk`, ADR 0109). `{ code, how: "show" | "email", reason }`: `show` → `{ how, url, qr }`, the link and a QR code
 * of it (SVG) for the customer to scan from the staff screen; `email` → `{ how }`, sent to the address on the booking only
 * (`409 LINK_NO_EMAIL` without one). `reason` says what was checked (`400 LINK_REASON_NEEDED`, or `LINK_REASON_ID` for an
 * identity number). The booking's own venue's staff only; written to the staff activity log with who, how and why.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { code, how, reason } = body;
  if (typeof code !== "string" || code.trim() === "" || code.length > 40) return NextResponse.json({ error: "code is required." }, { status: 400 });
  if (how !== "show" && how !== "email") return NextResponse.json({ error: "how is show or email." }, { status: 400 });
  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const denied = denyBookingVenue(admin, venueId);
  if (denied) return denied;
  const booking = (await findBookingByCode(code))!;
  const done = await reissueAtDesk(admin, booking, venueId, { how, reason });
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status });
  if (done.how === "email") await tickOutbox();
  return NextResponse.json(done, { headers: { "Cache-Control": "private, no-store" } });
}
