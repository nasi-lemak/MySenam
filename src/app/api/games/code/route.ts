import { NextRequest, NextResponse } from "next/server";
import { gameIdForCode } from "@/lib/games";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Wrong, withdrawn, run out or a game no longer taking players: one answer, so nothing is learnt by trying (ADR 0080). */
const NO_GAME = "That code does not lead to a game. Check it with whoever gave it to you.";

/**
 * `?code=` — the game a host's short code leads to (`{ gameId }`), for "Join with a code" on Find a game. The code then stands
 * where the game's link would: `/games?game=<id>&link=<code>` shows the game and lets the player ask to join. Limited per address
 * (`gameCode`), and the code is never echoed or stored as typed.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "gameCode");
  if (limited) return limited;
  const gameId = await gameIdForCode(req.nextUrl.searchParams.get("code") ?? "");
  if (gameId === null) return NextResponse.json({ error: NO_GAME, code: "GAME_CODE_INVALID" }, { status: 404 });
  return NextResponse.json({ gameId });
}
