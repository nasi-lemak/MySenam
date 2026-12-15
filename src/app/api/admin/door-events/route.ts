import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { jsonObject, refusal } from "@/lib/api";
import { PRIVATE_ANSWER } from "@/lib/booking-phone";
import { doorEvents, doorEventsQuery, venueHasDoor } from "@/lib/door-events";
import { reverseEntry, REVERSAL_REASONS } from "@/lib/entry-reversals";
import { getVenue } from "@/lib/store";
import { todayISO } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * The venue's recent door events for its front desk and managers (lib/door-events.ts;
 * docs/features/venue-operations.md#recent-door-events): `?venueId&kind?&door?&date?&from?&to?&before?` → a page of what
 * the venue's doors were answered and the admissions staff reversed, newest first, each person as a first name and initial,
 * never a number, an email or a credential; `{ hasDoor: false }` at a venue with no door. Its own staff only, desk or manager
 * (`denyVenue`), as the desk's *Here now* is.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const venue = await getVenue(venueId);
  if (!venue) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  if (!(await venueHasDoor(venueId))) return NextResponse.json({ hasDoor: false }, { headers: PRIVATE_ANSWER });
  const q = doorEventsQuery(req.nextUrl.searchParams, todayISO(venue.timeZone));
  if ("error" in q) return NextResponse.json({ error: q.error }, { status: 400 });
  const page = await doorEvents(venueId, venue.timeZone, q);
  return NextResponse.json(
    { hasDoor: true, ...page, doors: venue.courts.map((c) => ({ id: c.id, name: c.name })), reasons: REVERSAL_REASONS },
    { headers: PRIVATE_ANSWER }
  );
}

/**
 * `{ venueId, entryId, reason, note? }`: reverse a door's admission the person could not go through (lib/entry-reversals.ts,
 * ADR 0105): within 15 minutes of it, once, giving back what it spent. Desk or manager of the venue. Asked again, it answers
 * the reversal already made (`already: true`) and gives nothing back twice. Logged as `entry.reversed`.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  let body: Record<string, unknown>;
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const venueId = body.venueId;
  if (!Number.isInteger(venueId) || (venueId as number) <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId as number);
  if (denied) return denied;
  if (!Number.isInteger(body.entryId)) return NextResponse.json({ error: "entryId is required." }, { status: 400 });
  const done = await reverseEntry(venueId as number, body.entryId as number, { reason: body.reason, note: body.note }, { id: admin.id, name: admin.name });
  if (!done.ok) return refusal(done);
  if (!done.already)
    await logAction(admin, {
      venueId: venueId as number,
      action: "entry.reversed",
      detail: `Door admission reversed (entry ${done.entryId}): ${done.reason.replace(/_/g, " ")}${done.note ? `, "${done.note}"` : ""}; gave back ${
        done.restored === "pass_entry" ? "a pass entry" : done.restored === "day_pass_day" ? "a day pass's day" : done.restored === "travel_visit" ? "a travel visit" : "nothing (nothing was spent)"
      }`,
    });
  return NextResponse.json(done);
}
