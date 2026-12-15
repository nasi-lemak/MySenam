import { NextRequest, NextResponse } from "next/server";
import { entryResources } from "@/lib/entries";
import { apiCaller } from "@/lib/api-keys";
import { courtLinks } from "@/lib/court-links";
import { apiVenue } from "@/lib/public-api";
import { getVenue } from "@/lib/store";

export const dynamic = "force-dynamic";

/** The key's venue: its details, hours, staffed times and courts with their rates and shared floors (lib/public-api.ts `apiVenue`). */
export async function GET(req: NextRequest) {
  // A gateway's occupancy key sees its own courts only (ADR 0106).
  const caller = await apiCaller(req, "availability", { courtScoped: true });
  if (caller instanceof NextResponse) return caller;
  const venue = (await getVenue(caller.venueId))!;
  const mine = caller.courtIds ? new Set(caller.courtIds) : null;
  const own = <T,>(list: T[], court: (x: T) => number[]): T[] => (mine ? list.filter((x) => court(x).every((id) => mine.has(id))) : list);
  return NextResponse.json({
    venue: apiVenue(
      { ...venue, courts: own(venue.courts, (c) => [c.id]) },
      own(await entryResources(caller.venueId), (r) => [r.courtId]),
      own(await courtLinks(caller.venueId), (l) => [l.wholeId, l.partId])
    ),
  });
}
