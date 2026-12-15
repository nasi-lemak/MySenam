import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { storefrontForRequest } from "@/lib/storefront";
import { isMarketplace } from "@/lib/mode";
import { recentPlaySports, PLAY_HISTORY_MIN } from "@/lib/sport-preference";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** A hint from the account's existing established-play history, not a saved profile or family inference. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  if (!isMarketplace() || await storefrontForRequest(req)) return NextResponse.json({ error: "Not available." }, { status: 404, headers });
  const history = await recentPlaySports(user.id);
  return NextResponse.json({ sports: history.filter((p) => p.times >= PLAY_HISTORY_MIN).slice(0, 5).map((p) => p.sport) }, { headers });
}
