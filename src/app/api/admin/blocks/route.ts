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

/** A class in the way of a block: its name and time, as the schedule shows it. */
interface ClassInTheWay {
  id: number;
  name: string;
  start: number;
  end: number;
}

/** A court out of service in the way of a block: its days and the reason staff gave, if any. */
interface OutageInTheWay {
  id: number;
  startsOn: string;
  endsOn: string | null;
  reason: string | null;
}

interface InTheWay {
  /** Booking codes, earliest first. */
  bookings: string[];
  classes: ClassInTheWay[];
  outages: OutageInTheWay[];
}

/**
 * What holds any of the time asked for, on this court or one it shares space with, read from the same claims a block
 * goes around (lib/claims.ts `occupantsOn`, as `blockSlots` reads them): the bookings (their codes), the classes (their
 * names and times) and the courts out of service (their days and reasons), each earliest first (B130). Other holds
 * (a waiting-list offer, a move or an approval being decided, a competition's time) are not named.
 */
async function inTheWay(court: ClaimCourt, date: string, when: RequestedTime): Promise<InTheWay> {
  const { zone } = await courtVenueHours(court.id, date);
  const spans = spansOf(when);
  const held = asShown((await occupantsOn([court], date, zone)).get(court.id) ?? []).filter((o) =>
    spans.some((s) => o.occupied.start < s.end && o.occupied.end > s.start)
  );
  const ids = (pick: (o: (typeof held)[number]) => number | null) => [...new Set(held.map(pick).filter((id): id is number => id !== null))];
  const bookingIds = ids((o) => o.bookingId);
  const classIds = ids((o) => o.classId);
  const outageIds = ids((o) => o.outageId);
  const db = getDb();
  const bookings =
    bookingIds.length === 0
      ? []
      : ((await db.prepare("SELECT code FROM bookings WHERE id = ANY(?::int[]) ORDER BY start_min, code").all(bookingIds)) as { code: string }[]).map((r) => r.code);
  const classes =
    classIds.length === 0
      ? []
      : ((await db
          .prepare("SELECT id, name, start_min AS start, end_min AS \"end\" FROM classes WHERE id = ANY(?::int[]) ORDER BY start_min, name, id")
          .all(classIds)) as ClassInTheWay[]);
  const outages =
    outageIds.length === 0
      ? []
      : ((await db
          .prepare("SELECT id, starts_on AS \"startsOn\", ends_on AS \"endsOn\", reason FROM court_outages WHERE id = ANY(?::int[]) ORDER BY starts_on, id")
          .all(outageIds)) as OutageInTheWay[]);
  return { bookings, classes, outages };
}

/** What is in the way, in words for the refusal's English (staff screens say it in their own language from the lists). */
function inWords(way: InTheWay): string {
  return [
    ...way.bookings,
    ...way.classes.map((c) => `the class ${c.name} (${formatMinute(c.start)}–${formatMinute(c.end)})`),
    ...way.outages.map((o) => `the court out of service${o.reason ? ` (${o.reason})` : ""}`),
  ].join(", ");
}

/**
 * Block time (staff's schedule): a block goes around what is booked or scheduled, never over it. Where nothing could
 * be blocked because bookings, classes or a court out of service hold the time, it is refused (409) rather than
 * answered as done, naming them: `bookings` (codes), `classes` and `outages`, code `BLOCKED_BY_BOOKINGS` where a booking
 * is among them and `BLOCKED_IN_THE_WAY` where only classes or outages are. Where part of it could, `around` names the
 * bookings it went around and `aroundClasses` and `aroundOutages` the rest. Logged only when something was blocked.
 */
export async function POST(req: NextRequest) {
  const { error, input, admin, court } = await resolve(req);
  if (error) return error;
  const result = await blockSlots(input.courtId, input.date, input.when, input.reason, input.places, { safety: input.safety });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  // Places out of a shared facility go beside its bookings, not around them.
  const way: InTheWay = input.places === undefined ? await inTheWay(court, input.date, input.when) : { bookings: [], classes: [], outages: [] };
  const named = way.bookings.length + way.classes.length + way.outages.length > 0;
  if (result.changed === 0)
    return NextResponse.json(
      named
        ? {
            error:
              way.bookings.length > 0 && way.classes.length + way.outages.length === 0
                ? `Booked at that time: ${way.bookings.join(", ")}. Move or cancel the booking first.`
                : `In the way at that time: ${inWords(way)}. Move or cancel it first.`,
            code: way.bookings.length > 0 ? "BLOCKED_BY_BOOKINGS" : "BLOCKED_IN_THE_WAY",
            ...way,
          }
        : { error: "Nothing could be blocked at that time.", code: "NOTHING_BLOCKED", bookings: [], classes: [], outages: [] },
      { status: 409 }
    );
  await logAction(admin, {
    venueId: court.venueId,
    action: "block.added",
    detail: `${court.name}, ${input.date} ${timeOf(input.when)}${input.places ? `, ${input.places} place(s)` : ""}${input.safety ? " [safety closure]" : ""}${input.reason ? `: ${input.reason}` : ""}`,
  });
  return NextResponse.json({ changed: result.changed, around: way.bookings, aroundClasses: way.classes, aroundOutages: way.outages });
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
