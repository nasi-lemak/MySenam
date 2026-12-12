import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { ladderFilter, readListQuery } from "@/lib/competition-filters";
import { publicLadders } from "@/lib/ladders";
import { storefrontForRequest } from "@/lib/storefront";
import { type Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Ladders taking players, at venues customers can reach, narrowed by the list page's own
 * filters (lib/competition-filters.ts: the same parameters, each applied in the list's query before its limit; a value
 * not understood is left out). An unknown sport is refused.
 */
export async function GET(req: NextRequest) {
  const sport = req.nextUrl.searchParams.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  return NextResponse.json({
    ladders: await publicLadders({
      ...ladderFilter(readListQuery("ladders", req.nextUrl.searchParams)),
      sport: (sport as Sport) || undefined,
      venueIds: (await storefrontForRequest(req))?.venueIds,
    }),
  });
}
