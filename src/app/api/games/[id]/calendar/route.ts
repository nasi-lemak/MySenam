import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { gameCalendarFor, gameGoogleCalendar, gameIcs } from "@/lib/game-calendar";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

/**
 * A game's calendar entry (B300), `?format=ics` (the default) or `google`, for its host or a player who is in it.
 * Signed out, as from the *You're in* email on another device: signing in, then back to the game's card. Anybody
 * else, a game called off or none: one 404.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gameId = Number((await params).id);
  if (!Number.isInteger(gameId) || gameId <= 0) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  const format = req.nextUrl.searchParams.get("format");
  if (format !== null && format !== "ics" && format !== "google") return NextResponse.json({ error: "Unknown format." }, { status: 400, headers });
  const user = await getSessionUser(req);
  if (!user) return new Response(null, { status: 303, headers: { ...headers, Location: `/login?next=${encodeURIComponent(`/games?game=${gameId}`)}` } });
  const entry = await gameCalendarFor(gameId, user.id);
  if (!entry) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (format === "google") return NextResponse.redirect(gameGoogleCalendar(entry), { status: 303, headers });
  return new Response(gameIcs(entry), {
    headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="mysenam-game.ics"' },
  });
}
