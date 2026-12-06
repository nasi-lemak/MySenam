import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { hostableBookings } from "@/lib/games";

export const dynamic = "force-dynamic";

/**
 * The signed-in person's bookings still to come that a game could be opened on now (`{ codes }`), by the rules opening
 * one applies to the booking itself (lib/games.ts `hostableBookings`): where their bookings offer "Open this booking to
 * players". Signed out, `401` and no codes.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", codes: [] }, { status: 401 });
  return NextResponse.json({ codes: await hostableBookings(user.id) });
}
