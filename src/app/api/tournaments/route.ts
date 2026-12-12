import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { tournamentFilter, readListQuery } from "@/lib/competition-filters";
import { publicTournaments } from "@/lib/tournaments";
import { storefrontForRequest } from "@/lib/storefront";
import { type Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Tournaments coming up, or just played, narrowed by the list page's own
 * filters (lib/competition-filters.ts: the same parameters, each applied in the list's query before its limit; a value
 * not understood is left out). An unknown sport is refused.
 */
export async function GET(req: NextRequest) {
  const sport = req.nextUrl.searchParams.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  return NextResponse.json({
    tournaments: await publicTournaments({
      ...tournamentFilter(readListQuery("tournaments", req.nextUrl.searchParams)),
      sport: (sport as Sport) || undefined,
      venueIds: (await storefrontForRequest(req))?.venueIds,
    }),
  });
}
