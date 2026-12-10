import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { blockSlots, getCourt, unblockSlots } from "@/lib/store";
import { isValidDateString } from "@/lib/time";
import { readTime, type RequestedTime } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { formatMinute } from "@/lib/interval";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

async function parseBody(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const { courtId, date, reason, places } = body ?? {};
    if (!Number.isInteger(courtId) || (courtId as number) <= 0) return null;
    if (typeof date !== "string" || !isValidDateString(date)) return null;
    // Exact minutes (start and end), or the staff schedule's columns (hours).
    const time = readTime(body ?? {});
    if (!time.ok) return null;
    return {
      courtId: courtId as number,
      date,
      when: time.when,
      reason: typeof reason === "string" && reason.trim() !== "" ? reason.trim() : undefined,
      // Absent means the whole resource; a number takes that many places out.
      places: Number.isInteger(places) ? (places as number) : undefined,
      // A safety closure (a hazard, outdoor safety): said so in the record and the log; nothing overrides a block either way (ADR 0046).
      safety: body.safety === true,
    };
  } catch {
    return null;
  }
}

/** Shared validation + venue scoping for both verbs. */
async function resolve(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return { error: admin };

  const input = await parseBody(req);
  if (!input)
    return {
      error: NextResponse.json(
        { error: "courtId, date, and start and end (minutes of the day or HH:MM) or hours[] are required." },
        { status: 400 }
      ),
    };

  const court = await getCourt(input.courtId);
  if (!court)
    return { error: NextResponse.json({ error: "Court not found." }, { status: 404 }) };
  const denied = denyVenue(admin, court.venueId);
  if (denied) return { error: denied };

  return { input, admin, court };
}

/** The time asked for, in words for the activity log. */
function timeOf(when: RequestedTime): string {
  if (when.start !== undefined)
    return `${formatMinute(when.start)}–${formatMinute(when.end ?? when.start + (when.minutes ?? 0))}`;
  return (when.hours ?? []).map((h) => formatMinute(Math.round(h * 60))).join(", ");
}

/** The minutes asked for, as spans: exact minutes, or each schedule column taken as the hour it starts. */
function spansOf(when: RequestedTime): { start: number; end: number }[] {
  if (when.start !== undefined) return [{ start: when.start, end: when.end ?? when.start + (when.minutes ?? 0) }];
  return (when.hours ?? []).map((h) => ({ start: Math.round(h * 60), end: Math.round(h * 60) + 60 }));
}

/** The confirmed bookings on the court that day that hold any of the time asked for: what a block goes around. */
async function bookingsInTheWay(courtId: number, date: string, when: RequestedTime): Promise<string[]> {
  const rows = (await getDb()
    .prepare("SELECT code, start_min, end_min FROM bookings WHERE court_id = ? AND date = ? AND status = 'confirmed' ORDER BY start_min, code")
    .all(courtId, date)) as { code: string; start_min: number; end_min: number }[];
  const spans = spansOf(when);
  return rows.filter((b) => spans.some((s) => b.start_min < s.end && b.end_min > s.start)).map((b) => b.code);
}

/**
 * Block time (staff's schedule): a block goes around what is booked, never over it. Where nothing could be blocked
 * because bookings hold the time, it is refused (409, `BLOCKED_BY_BOOKINGS`, with the bookings' codes) rather than
 * answered as done; where part of it could, `around` names the bookings it went around. Logged only when something
 * was blocked.
 */
export async function POST(req: NextRequest) {
  const { error, input, admin, court } = await resolve(req);
  if (error) return error;
  const result = await blockSlots(input.courtId, input.date, input.when, input.reason, input.places, { safety: input.safety });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  // Places out of a shared facility go beside its bookings, not around them.
  const around = input.places === undefined ? await bookingsInTheWay(input.courtId, input.date, input.when) : [];
  if (result.changed === 0)
    return NextResponse.json(
      around.length > 0
        ? { error: `Booked at that time: ${around.join(", ")}. Move or cancel the booking first.`, code: "BLOCKED_BY_BOOKINGS", bookings: around }
        : { error: "Nothing could be blocked at that time.", code: "NOTHING_BLOCKED", bookings: [] },
      { status: 409 }
    );
  await logAction(admin, {
    venueId: court.venueId,
    action: "block.added",
    detail: `${court.name}, ${input.date} ${timeOf(input.when)}${input.places ? `, ${input.places} place(s)` : ""}${input.safety ? " [safety closure]" : ""}${input.reason ? `: ${input.reason}` : ""}`,
  });
  return NextResponse.json({ changed: result.changed, around });
}

export async function DELETE(req: NextRequest) {
  const { error, input, admin, court } = await resolve(req);
  if (error) return error;
  const result = await unblockSlots(input.courtId, input.date, input.when);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  // Logged only when block time was taken off.
  if (result.changed > 0)
    await logAction(admin, { venueId: court.venueId, action: "block.removed", detail: `${court.name}, ${input.date} ${timeOf(input.when)}` });
  return NextResponse.json({ changed: result.changed });
}
