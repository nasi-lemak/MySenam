import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { claimByCheckedPhone, claimByLink } from "@/lib/booking-recovery";
import { PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Signed in, `{code}` → `{ok: true, code}`: a booking made without an account put on this one, where the phone number the
 * account has checked is the booking's (lib/booking-recovery.ts `claimByCheckedPhone`, ADR 0109). `409
 * BOOKING_CLAIM_UNCHECKED` where the account's number is not checked; one `404 BOOKING_CLAIM_REFUSED` for every booking it
 * cannot have (none by that code, another number's, another account's, one naming a child).
 *
 * `{code, token}`: proved instead by the booking's own signed link, `token` its `t` (`claimByLink`, S71), with no number
 * checked; the same one refusal for a link that is not the booking's. The link is read from this body only, never from
 * a header or the address, and never logged.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: PRIVATE_ANSWER });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const byLink = typeof body.token === "string" && body.token !== "";
  const done = byLink ? await claimByLink(user.id, body.code, body.token) : await claimByCheckedPhone(user.id, body.code);
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status, headers: PRIVATE_ANSWER });
  return NextResponse.json({ ok: true, code: done.booking.code }, { headers: PRIVATE_ANSWER });
}
