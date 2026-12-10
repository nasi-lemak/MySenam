import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { hostableBookings, notHostable } from "@/lib/games";

export const dynamic = "force-dynamic";

/**
 * The signed-in person's bookings still to come that a game could be opened on now (`{ codes }`), by the rules opening
 * one applies to the booking itself (lib/games.ts `hostableBookings`): where their bookings offer "Open this booking to
 * players". With them, those still to come that cannot take a game and why (`notHostable`: `{ code, error, errorCode? }`),
 * for "Host a game" with none to use. Signed out, `401` and no codes.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", codes: [] }, { status: 401 });
  const [codes, refused] = await Promise.all([hostableBookings(user.id), notHostable(user.id)]);
  return NextResponse.json({ codes, notHostable: refused });
}
