import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { cantComeFor, giveNotice, releaseFor, withdrawNotice, type AbsenceActor } from "@/lib/absence-notices";
import { tickOutbox } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * "Can't come" for a class place (lib/absence-notices.ts; docs/features/programmes.md#cant-come-to-a-class), for one of the
 * account's own bookings or a class place of a child it is a live guardian of. GET `?bookingId` → `{ cantCome }`: whether it is
 * still a cancellation (before the cutoff, the booking's own customer), a notice, or closed, and whether a notice stands.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const found = await cantComeFor(Number(req.nextUrl.searchParams.get("bookingId")), { kind: "account", userId: user.id, name: user.name });
  if (!found.ok) return refusal(found, found.code === "BOOKING_NOT_FOUND" ? 404 : 409);
  return NextResponse.json({ cantCome: found }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ bookingId, withdraw?: true }`: tell the venue they can't come (marked excused, nothing refunded), or take that back.
 * `{ bookingId, release: "give-up" | "take-back" }`: give the place up for this session, nothing refunded, the waiting list offered
 * it; or take it back while nobody has been offered it (lib/class-place-releases.ts).
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "absence");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.bookingId)) return NextResponse.json({ error: "bookingId is required." }, { status: 400 });
  const actor: AbsenceActor = { kind: "account", userId: user.id, name: user.name };
  if (body.release !== undefined) {
    if (body.release !== "give-up" && body.release !== "take-back") return NextResponse.json({ error: "release is give-up or take-back." }, { status: 400 });
    const done = await releaseFor(body.bookingId as number, actor, body.release);
    if (!done.ok) return refusal(done, done.code === "BOOKING_NOT_FOUND" ? 404 : 409);
    // A place offered to the waiting list is told through the outbox, as a cancellation's is.
    if (done.offered) await tickOutbox();
    const { offered, ...cantCome } = done;
    return NextResponse.json({ cantCome, offered });
  }
  const done = body.withdraw === true ? await withdrawNotice(body.bookingId as number, actor) : await giveNotice(body.bookingId as number, actor);
  if (!done.ok) return refusal(done, done.code === "BOOKING_NOT_FOUND" ? 404 : 409);
  return NextResponse.json({ cantCome: done });
}
