import { NextRequest, NextResponse } from "next/server";
import { NEXT_FREE_MAX_VENUES, nextFreeTimes, type NextFreeAsk } from "@/lib/next-free";
import { rateLimit } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";
import { MAX_COURT_HOURS } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Public: the next free time for each venue card on a page (lib/next-free.ts), in one request. `v=12:badminton` once per
 * card (venue and activity; at most a page's worth are answered) and `minutes` (60 unless given). Answers
 * `{ times: { "12": { date, startMin, endMin, courtId, totalPrice, days, clockMin, … } | null } }`: null where nothing
 * was found in the days looked at. The same for anybody, nothing personal; never cached, as times are taken.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "quote", "next-free");
  if (limited) return limited;
  const params = req.nextUrl.searchParams;
  const asks: NextFreeAsk[] = [];
  for (const v of params.getAll("v").slice(0, NEXT_FREE_MAX_VENUES)) {
    const m = /^(\d{1,9}):([a-z0-9_-]{1,40})$/.exec(v);
    if (!m) return NextResponse.json({ error: "v is a venue id and an activity: 12:badminton." }, { status: 400 });
    asks.push({ venueId: Number(m[1]), sport: m[2] });
  }
  const minutesParam = params.get("minutes");
  const minutes = minutesParam === null || minutesParam === "" ? 60 : Number(minutesParam);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_COURT_HOURS * 60)
    return NextResponse.json({ error: `A booking is 1 minute to ${MAX_COURT_HOURS} hours long.` }, { status: 400 });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  const found = await nextFreeTimes(asks, { minutes, venueIds });
  return NextResponse.json({ times: Object.fromEntries(found) }, { headers: { "Cache-Control": "no-store" } });
}
