import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { makeupForGuest, makeupOptions, takeMakeup } from "@/lib/class-makeups";
import { refuse } from "@/lib/entitlements";
import { currentLocale } from "@/lib/locale";
import { notifyClassEnrolled, rememberLocale, tickOutbox } from "@/lib/notify";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { findBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "Booking not found. Check the code and phone number." }, { status: 404 });

/**
 * A make-up earned on a class place, by the missed booking's code and phone number, as My Booking reaches it (lib/class-makeups.ts;
 * docs/features/programmes.md#make-ups). GET `?code`, the phone in
 * `X-Booking-Phone` (lib/booking-phone.ts) → `{ makeup, sessions }` (none: `makeup: null`).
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
  const makeup = await makeupForGuest(booking.id);
  if (!makeup) return NextResponse.json({ makeup: null, sessions: [] }, { headers: PRIVATE_ANSWER });
  const found = await makeupOptions(makeup.id, { kind: "guest", bookingId: booking.id });
  if (!found.ok) return refusal(found, 404);
  return NextResponse.json({ makeup: found.makeup, sessions: found.sessions }, { headers: PRIVATE_ANSWER });
}

/** `{ code, phone, classId }`: take one place in that session with the booking's make-up, at no price. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.code !== "string" || typeof body.phone !== "string" || !Number.isInteger(body.classId))
    return NextResponse.json({ error: "code, phone and classId are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(body.code, body.phone);
  if (!booking) return notFound();
  if (!(await mayManageBooking(req, booking, body.token))) return managementRequired();
  const makeup = await makeupForGuest(booking.id);
  if (!makeup) return refusal(refuse("MAKEUP_NOT_FOUND"), 404);
  const used = await takeMakeup(makeup.id, body.classId as number, { kind: "guest", bookingId: booking.id });
  if (!used.ok) return refusal(used, used.code === "MAKEUP_NOT_FOUND" ? 404 : 409);
  const locale = await currentLocale();
  await rememberLocale([used.booking.id], locale);
  await notifyClassEnrolled(used.booking, locale, used.session);
  await tickOutbox();
  return NextResponse.json({ booking: used.booking, session: used.session, makeup: used.makeup }, { status: 201 });
}
