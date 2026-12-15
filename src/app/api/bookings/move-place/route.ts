import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { movePlace, placeMoveOptions } from "@/lib/class-place-moves";
import { notifyRescheduled, tickOutbox } from "@/lib/notify";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { findBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "Booking not found. Check the code and phone number." }, { status: 404 });

/**
 * Moving a class place to another session of the same class by the booking's code and phone number, as cancelling is
 * (lib/class-place-moves.ts; docs/features/programmes.md#moving-your-own-place-to-another-session). GET `?code`, the phone in
 * `X-Booking-Phone` (lib/booking-phone.ts) → `{ sessions }`.
 */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const phone = bookingPhone(req);
  if (!code || !phone) return NextResponse.json({ error: "code and phone are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(code, phone);
  if (!booking) return notFound();
  if (!(await mayManageBooking(req, booking))) return managementRequired();
  const found = await placeMoveOptions(booking.id, { kind: "guest" });
  if (!found.ok) return refusal(found);
  return NextResponse.json({ sessions: found.sessions }, { headers: PRIVATE_ANSWER });
}

/** `{ code, phone, classId }`: move the place there, once, before the cutoff; no money moves. The customer and the venue are told. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.code !== "string" || typeof body.phone !== "string" || !Number.isInteger(body.classId))
    return NextResponse.json({ error: "code, phone and classId are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(body.code, body.phone);
  if (!booking) return notFound();
  if (!(await mayManageBooking(req, booking, body.token))) return managementRequired();
  const done = await movePlace(booking.id, body.classId as number, { kind: "guest" });
  if (!done.ok) return refusal(done);
  await notifyRescheduled(done.booking, "customer", 0, { date: done.from.date, startMin: done.from.startMin });
  await tickOutbox();
  return NextResponse.json({ booking: done.booking, session: done.to });
}
