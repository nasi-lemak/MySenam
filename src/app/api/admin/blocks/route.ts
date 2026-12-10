import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { blockSlots, courtVenueHours, getCourt, unblockSlots } from "@/lib/store";
import { asShown, occupantsOn, type ClaimCourt } from "@/lib/claims";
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

/**
 * The bookings that hold any of the time asked for, on this court or one it shares space with, read from the same
 * claims a block goes around (lib/claims.ts `occupantsOn`, as `blockSlots` reads them): their codes, earliest first.
 * Classes, outages and other holds in the way are not bookings and are not named.
 */
async function bookingsInTheWay(court: ClaimCourt, date: string, when: RequestedTime): Promise<string[]> {
  const { zone } = await courtVenueHours(court.id, date);
  const spans = spansOf(when);
  const held = asShown((await occupantsOn([court], date, zone)).get(court.id) ?? []).filter(
    (o) => o.bookingId !== null && spans.some((s) => o.occupied.start < s.end && o.occupied.end > s.start)
  );
  if (held.length === 0) return [];
  const rows = (await getDb()
    .prepare("SELECT code FROM bookings WHERE id = ANY(?::int[]) ORDER BY start_min, code")
    .all([...new Set(held.map((o) => o.bookingId as number))])) as { code: string }[];
  return rows.map((r) => r.code);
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
  const around = input.places === undefined ? await bookingsInTheWay(court, input.date, input.when) : [];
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
