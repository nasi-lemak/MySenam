import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { bookerSplit, splitPath } from "@/lib/splits";
import { venueBaseUrl } from "@/lib/storefront";
import { findBooking, getCourt } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * `{ code, phone }` → the booker's own split, if the booking has one: the link, how many ways, and each friend's share as
 * paid by the name they gave or not yet paid (lib/splits.ts `sharesOf`). Never a payer's number or email. The code and
 * number are the proof, as for splitting it; `{ split: null }` alike for a booking not split and for a wrong code or
 * number, so the answer confirms neither. Its own budget (`splitShares`): every unpaid booking on a page asks as it opens.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "splitShares");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.code !== "string" || typeof body.phone !== "string")
    return NextResponse.json({ error: "code and phone are required." }, { status: 400 });
  const mine = await bookerSplit(body.code, body.phone);
  if (!mine) return NextResponse.json({ split: null });
  const booking = (await findBooking(body.code, body.phone))!;
  const court = (await getCourt(booking.courtId))!;
  return NextResponse.json({ split: mine.split, url: `${await venueBaseUrl(court.venueId)}${splitPath(mine.split.token)}`, shares: mine.shares });
}
