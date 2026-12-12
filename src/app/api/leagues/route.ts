import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { leagueFilter, readListQuery } from "@/lib/competition-filters";
import { publicLeagues } from "@/lib/leagues";
import { storefrontForRequest } from "@/lib/storefront";
import { type Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Leagues taking players, narrowed by the list page's own
 * filters (lib/competition-filters.ts: the same parameters, each applied in the list's query before its limit; a value
 * not understood is left out). An unknown sport is refused.
 */
export async function GET(req: NextRequest) {
  const sport = req.nextUrl.searchParams.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  return NextResponse.json({
    leagues: await publicLeagues({
      ...leagueFilter(readListQuery("leagues", req.nextUrl.searchParams)),
      sport: (sport as Sport) || undefined,
      venueIds: (await storefrontForRequest(req))?.venueIds,
    }),
  });
}
