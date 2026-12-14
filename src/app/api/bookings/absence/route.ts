import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { cantComeFor, giveNotice, releaseFor, withdrawNotice, type AbsenceActor } from "@/lib/absence-notices";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { tickOutbox } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { findBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "Booking not found. Check the code and phone number." }, { status: 404 });

/**
 * "Can't come" for a class place by the booking's code and phone number, as cancelling is (lib/absence-notices.ts;
 * docs/features/programmes.md#cant-come-to-a-class). GET `?code`, the phone in `X-Booking-Phone` (lib/booking-phone.ts) → `{ cantCome }`.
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
  const found = await cantComeFor(booking.id, { kind: "guest", name: booking.name });
  if (!found.ok) return refusal(found);
  return NextResponse.json({ cantCome: found }, { headers: PRIVATE_ANSWER });
}

/**
 * `{ code, phone, withdraw?: true }`: tell the venue they can't come (marked excused, nothing refunded), or take that back.
 * `{ code, phone, release: "give-up" | "take-back" }`: give the place up for this session, or take it back (lib/class-place-releases.ts).
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.code !== "string" || typeof body.phone !== "string") return NextResponse.json({ error: "code and phone are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(body.code, body.phone);
  if (!booking) return notFound();
  if (!(await mayManageBooking(req, booking, body.token))) return managementRequired();
  const user = await getSessionUser(req);
  const actor: AbsenceActor = { kind: "guest", name: user?.name ?? booking.name };
  if (body.release !== undefined) {
    if (body.release !== "give-up" && body.release !== "take-back") return NextResponse.json({ error: "release is give-up or take-back." }, { status: 400 });
    const released = await releaseFor(booking.id, actor, body.release);
    if (!released.ok) return refusal(released);
    if (released.offered) await tickOutbox();
    const { offered, ...cantCome } = released;
    return NextResponse.json({ cantCome, offered }, { headers: PRIVATE_ANSWER });
  }
  const done = body.withdraw === true ? await withdrawNotice(booking.id, actor) : await giveNotice(booking.id, actor);
  if (!done.ok) return refusal(done);
  return NextResponse.json({ cantCome: done });
}
