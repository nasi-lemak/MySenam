import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { checkInByToken, getCourt, getVenue } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Public self-service check-in from the QR code on a booking. Whoever holds the QR (a screenshot passed round a group, a
 * door's scan) is told only what the check-in page shows: the first name, the time, the court and the booking's code;
 * never the number, email, price, payment or anything else on the booking (ADR 0090: an entry credential grants entry, not
 * the booking's details).
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { token } = (body ?? {}) as Record<string, unknown>;
  if (typeof token !== "string" || token.trim() === "")
    return NextResponse.json({ error: "token is required." }, { status: 400 });

  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;

  const result = await checkInByToken(token);
  if (!result.ok) return refusal(result);

  const court = (await getCourt(result.booking.courtId))!;
  const venue = (await getVenue(court.venueId))!;
  const b = result.booking;
  return NextResponse.json({
    booking: { code: b.code, date: b.date, startHour: b.startHour, endHour: b.endHour, name: b.name.trim().split(/\s+/)[0] ?? "" },
    court: { name: court.name, sport: court.sport },
    venue: { name: venue.name, area: venue.area },
  });
}
