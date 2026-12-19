import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { movePlace, placeMoveOptions } from "@/lib/class-place-moves";
import { notifyRescheduled, tickOutbox } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Moving one class place to another session of the same class, from *Can't come* (lib/class-place-moves.ts;
 * docs/features/programmes.md#moving-your-own-place-to-another-session), for one of the account's own bookings or a class place of a
 * child it is a live guardian of. GET `?bookingId` → `{ sessions }`: the same class's other sessions at the same price with a place free.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const found = await placeMoveOptions(Number(req.nextUrl.searchParams.get("bookingId")), { kind: "account", userId: user.id });
  if (!found.ok) return refusal(found, found.code === "BOOKING_NOT_FOUND" ? 404 : 409);
  return NextResponse.json({ sessions: found.sessions }, { headers: { "Cache-Control": "no-store" } });
}

/** `{ bookingId, classId }`: move the place there, once, before the cutoff; no money moves. The customer and the venue are told. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "move-place");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.bookingId) || !Number.isInteger(body.classId))
    return NextResponse.json({ error: "bookingId and classId are required." }, { status: 400 });
  const done = await movePlace(body.bookingId as number, body.classId as number, { kind: "account", userId: user.id });
  if (!done.ok) return refusal(done, done.code === "BOOKING_NOT_FOUND" ? 404 : 409);
  // Told as a customer's own change of a booking: the booking's email with the new calendar invite, and the venue's change alert.
  await notifyRescheduled(done.booking, "customer", 0, { date: done.from.date, startMin: done.from.startMin });
  await tickOutbox();
  return NextResponse.json({ booking: done.booking, session: done.to });
}
