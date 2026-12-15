import { NextRequest, NextResponse } from "next/server";
import { changesAfter, MAX_CHANGES } from "@/lib/api-changes";
import { apiCaller } from "@/lib/api-keys";

export const dynamic = "force-dynamic";

/**
 * `?after=<cursor>&limit=` → the events the venue's webhooks are sent, in order, after the cursor (lib/api-changes.ts), for a device
 * that cannot receive a webhook: `{ events, next, more }`. Without `after`, no events and the cursor of now. A cursor older than 7
 * days is 410 (`CURSOR_EXPIRED`): start again from `/bookings` and `/occupancy`. Read and write keys see each booking as the API gives
 * it; an occupancy key sees nothing personal (migration 0380).
 */
export async function GET(req: NextRequest) {
  // A gateway's occupancy key is told of its own courts only (ADR 0106).
  const caller = await apiCaller(req, "occupancy", { courtScoped: true });
  if (caller instanceof NextResponse) return caller;
  const q = req.nextUrl.searchParams;
  const limitRaw = q.get("limit");
  const limit = limitRaw === null ? undefined : Number(limitRaw);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > MAX_CHANGES))
    return NextResponse.json({ error: `limit is a whole number from 1 to ${MAX_CHANGES}.` }, { status: 400 });
  const answer = await changesAfter(caller.venueId, caller.scope, { after: q.get("after"), limit, courtIds: caller.courtIds ?? null });
  if (!answer.ok) return NextResponse.json({ error: answer.error, code: answer.code }, { status: answer.status, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ events: answer.events, next: answer.next, more: answer.more }, { headers: { "Cache-Control": "no-store" } });
}
