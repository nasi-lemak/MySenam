import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { teamLeagueFilter, readListQuery } from "@/lib/competition-filters";
import { publicTeamLeagues } from "@/lib/team-leagues";
import { storefrontForRequest } from "@/lib/storefront";

export const dynamic = "force-dynamic";

/**
 * Leagues of teams taking teams or under way, narrowed by the list page's own
 * filters (lib/competition-filters.ts: the same parameters, each applied in the list's query before its limit; a value
 * not understood is left out). An unknown sport is refused.
 */
export async function GET(req: NextRequest) {
  const sport = req.nextUrl.searchParams.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  return NextResponse.json({
    leagues: await publicTeamLeagues({
      ...teamLeagueFilter(readListQuery("team-leagues", req.nextUrl.searchParams)),
      sport: sport || undefined,
      venueIds: (await storefrontForRequest(req))?.venueIds,
    }),
  });
}
