import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { againSettings, organiseAgainLink } from "@/lib/games";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * *Organise again* (docs/features/matchmaking.md#organise-again), for the game's own host, signed in:
 * `{ url }`, the venue page with the old game's booking picked again on the next day it is free, which leads on to opening
 * the new game; or, with `?prefill=1`, `{ settings }`, the old game's settings to fill the form with (never its money,
 * players, invitations, attendance or results; how many players could be asked again, never who).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const gameId = Number((await params).id);
  if (!Number.isInteger(gameId) || gameId <= 0) return NextResponse.json({ error: "Invalid game." }, { status: 400 });
  const headers = { "Cache-Control": "private, no-store" };
  if (req.nextUrl.searchParams.get("prefill") === "1") {
    const settings = await againSettings(user.id, gameId);
    if (!settings) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ settings }, { headers });
  }
  // Finding the next free date reads a venue's days: limited as looking a booking up is.
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const url = await organiseAgainLink(user.id, gameId);
  if (!url) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ url }, { headers });
}
