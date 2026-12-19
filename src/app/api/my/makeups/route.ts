import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { makeupOptions, makeupsForAccount, takeMakeup } from "@/lib/class-makeups";
import { currentLocale } from "@/lib/locale";
import { notifyClassEnrolled, rememberLocale, tickOutbox } from "@/lib/notify";
import { recordBookedFor } from "@/lib/participant-bookings";
import { phoneRefusal } from "@/lib/phone-check";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Make-ups (lib/class-makeups.ts; docs/features/programmes.md#make-ups) for the signed-in account: those earned on its own bookings'
 * places and on the places of children it is a live guardian of. GET → `{ makeups }`; GET `?id` → `{ makeup, sessions }`, the sessions
 * of the same class it may be used in.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (id === null) return NextResponse.json({ makeups: await makeupsForAccount(user.id) }, { headers: { "Cache-Control": "no-store" } });
  const found = await makeupOptions(Number(id), { kind: "account", userId: user.id });
  if (!found.ok) return refusal(found, 404);
  return NextResponse.json({ makeup: found.makeup, sessions: found.sessions }, { headers: { "Cache-Control": "no-store" } });
}

/** `{ makeupId, classId }`: take one place in that session with the make-up, at no price. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "makeup");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.makeupId) || !Number.isInteger(body.classId))
    return NextResponse.json({ error: "makeupId and classId are required." }, { status: 400 });
  // An account books with a number the venue can reach, as enrolling does.
  const noPhone = await phoneRefusal(user.id);
  if (noPhone) return refusal(noPhone, 403);
  const used = await takeMakeup(body.makeupId as number, body.classId as number, { kind: "account", userId: user.id });
  if (!used.ok) return refusal(used, used.code === "MAKEUP_NOT_FOUND" ? 404 : 409);
  if (used.makeup.participantId !== null)
    await recordBookedFor([{ id: used.makeup.participantId, name: used.makeup.forName ?? "" }], { userId: user.id, name: user.name }, {
      venueId: used.session.venueId,
      codes: [used.booking.code],
      how: "class",
    });
  const locale = await currentLocale();
  await rememberLocale([used.booking.id], locale);
  await notifyClassEnrolled(used.booking, locale, used.session);
  await tickOutbox();
  return NextResponse.json({ booking: used.booking, session: used.session, makeup: used.makeup }, { status: 201 });
}
