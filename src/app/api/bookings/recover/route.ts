import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { bookingRecoveryPath } from "@/lib/booking-access";
import { PRIVATE_ANSWER } from "@/lib/booking-phone";
import { currentLocale } from "@/lib/locale";
import { tickOutbox } from "@/lib/notify";
import { enqueue } from "@/lib/outbox";
import { rateLimit } from "@/lib/rate-limit";
import { findBooking, getCourt } from "@/lib/store";
import { venueBaseUrl } from "@/lib/storefront";

export const dynamic = "force-dynamic";

/** Send recovery only to the address already kept with the booking. Never return the link or address. */
export async function POST(req: NextRequest) {
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { code, phone } = body;
  if (typeof code !== "string" || !code.trim() || code.length > 40 ||
      typeof phone !== "string" || !phone.trim() || phone.length > 30)
    return NextResponse.json({ error: "code and phone are required." }, { status: 400, headers: PRIVATE_ANSWER });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(code, phone);
  if (booking?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.email)) {
    const court = await getCourt(booking.courtId);
    if (court) {
      const now = Date.now();
      // Per booking, independent of caller address; ordinary outbox recipient caps apply too.
      // Security mail hides its body from staff and forgets the link after delivery or abandonment.
      await enqueue({
        bookingId: booking.id, venueId: court.venueId, kind: "account_email", channel: "email",
        recipient: booking.email, locale: await currentLocale(),
        subject: "mine.recoverySubject", body: "mine.recoveryBody",
        vars: { link: `${await venueBaseUrl(court.venueId)}${bookingRecoveryPath(booking.code, now)}` },
        dedupeKey: `booking-recovery:${booking.id}:${Math.floor(now / (15 * 60_000))}`,
        expiresMinutes: 29,
      });
      await tickOutbox();
    }
  }
  return NextResponse.json({ ok: true }, { headers: PRIVATE_ANSWER });
}
