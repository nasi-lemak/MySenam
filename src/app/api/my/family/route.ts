import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { familySessions, reminderCopiesOf, setReminderCopy } from "@/lib/family-bookings";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * A family's sessions (lib/family-bookings.ts; docs/features/booking.md#a-familys-sessions): the upcoming bookings of the children
 * this account is a live guardian of, whoever made them, each naming only this guardian's own children on it; and `copies`, the
 * children it asked for a copy of the day-before reminder of.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  // The reader's language, for the words in place of a lane given on arrival (lib/lanes.ts).
  const asked = req.cookies.get(LOCALE_COOKIE)?.value;
  return NextResponse.json(
    { sessions: await familySessions(user.id, asked && isLocale(asked) ? asked : "en"), copies: await reminderCopiesOf(user.id) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** `{ participantId, reminderCopy: boolean }`: a copy of the day-before reminder of that child's sessions somebody else booked, or none. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "family");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.reminderCopy !== "boolean") return NextResponse.json({ error: "Say reminderCopy: true or false." }, { status: 400 });
  if (!(await setReminderCopy(user.id, body.participantId, body.reminderCopy))) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ copies: await reminderCopiesOf(user.id) });
}
