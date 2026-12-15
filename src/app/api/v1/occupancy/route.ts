import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-keys";
import { instantOf } from "@/lib/interval";
import { MAX_OCCUPANCY_PAGE, occupancyPage, readOccupancyCursor } from "@/lib/occupancy";
import { MAX_RANGE_DAYS, spanDays } from "@/lib/public-api";
import { getCourt, getVenue } from "@/lib/store";
import { addDays, isValidDateString } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * `?from=&to=` (the venue's days, at most 31) → what else occupies the venue's courts in them, besides bookings: classes, blocks,
 * outages and a competition's held time, each with its court, instants, buffers and kind, never who (lib/occupancy.ts), a page at a
 * time as `GET /bookings` is: `limit` (1 to 1000, 1000 when not given), `after` (the `next` of the page before), `courtId`. Occupancy,
 * read and write keys (migration 0380).
 */
export async function GET(req: NextRequest) {
  // A gateway's occupancy key reads its own courts' only (ADR 0106).
  const caller = await apiCaller(req, "occupancy", { courtScoped: true });
  if (caller instanceof NextResponse) return caller;
  const q = req.nextUrl.searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? from;
  if (!isValidDateString(from) || !isValidDateString(to) || to < from)
    return NextResponse.json({ error: "from and to (YYYY-MM-DD) are required, to not before from." }, { status: 400 });
  if (spanDays(from, to) > MAX_RANGE_DAYS) return NextResponse.json({ error: `At most ${MAX_RANGE_DAYS} days at a time.` }, { status: 400 });
  const limitRaw = q.get("limit");
  const limit = limitRaw === null ? MAX_OCCUPANCY_PAGE : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_OCCUPANCY_PAGE)
    return NextResponse.json({ error: `limit is a whole number from 1 to ${MAX_OCCUPANCY_PAGE}.` }, { status: 400 });
  const after = q.get("after");
  if (after !== null && !readOccupancyCursor(after)) return NextResponse.json({ error: "after must be the next value of an earlier page." }, { status: 400 });
  const courtRaw = q.get("courtId");
  const courtId = courtRaw === null ? null : Number(courtRaw);
  if (courtId !== null) {
    const court = Number.isInteger(courtId) && courtId > 0 ? await getCourt(courtId) : null;
    if (!court || court.venueId !== caller.venueId || (caller.courtIds && !caller.courtIds.includes(courtId)))
      return NextResponse.json({ error: "That court is not at this key's venue." }, { status: 404 });
  }
  const zone = (await getVenue(caller.venueId))?.timeZone ?? "Asia/Kuala_Lumpur";
  // From the start of the first day to the start of the day after the last, where the venue is.
  const window = { from: instantOf(from, 0, zone), to: instantOf(addDays(to, 1), 0, zone) };
  return NextResponse.json(await occupancyPage(caller.venueId, { ...window, courtId, courtIds: caller.courtIds ?? null, limit, after }));
}
