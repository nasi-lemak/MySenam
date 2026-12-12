import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { mySeries, startSeries, weeklyBookings } from "@/lib/game-series";
import type { Level } from "@/lib/games";
import type { Intensity } from "@/lib/player-profiles";
import { phoneRefusal } from "@/lib/phone-check";
import { refusal } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import type { Who } from "@/lib/who";

export const dynamic = "force-dynamic";

/**
 * The signed-in host's weekly games still going, each with its dates' games and the booking that would carry it on
 * (lib/game-series.ts); and `weeklyBookings`, the host's weekly bookings not yet any weekly game's, to carry one on into.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ series: await mySeries(user.id), weeklyBookings: await weeklyBookings(user.id) });
}

/**
 * `{ bookingCode, title?, format?, equipment?, spots, level, share, autoAccept, note?, who?, visibility?, waitlist?, intensity?, adultsOnly?, groupId? }`:
 * make one of your weekly bookings a weekly game, a game on each upcoming date (the title its dates' title too); with `groupId`, a group you are in gets
 * each week's roll call (lib/roll-call.ts).
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const noPhone = await phoneRefusal(user.id);
  if (noPhone) return refusal(noPhone, 403);
  const limited = await rateLimit(req, "booking");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.bookingCode !== "string") return NextResponse.json({ error: "Which booking?" }, { status: 400 });
  const result = await startSeries(user.id, {
    bookingCode: body.bookingCode,
    title: typeof body.title === "string" ? body.title : undefined,
    spots: Number(body.spots),
    level: typeof body.level === "string" && body.level ? (body.level as Level) : null,
    share: Number(body.share),
    autoAccept: body.autoAccept === true,
    note: typeof body.note === "string" ? body.note : undefined,
    who: typeof body.who === "string" ? (body.who as Who) : undefined,
    visibility: body.visibility === "private" ? "private" : "public",
    waitlist: body.waitlist === true,
    intensity: typeof body.intensity === "string" ? (body.intensity as Intensity) : undefined,
    adultsOnly: body.adultsOnly === true,
    format: typeof body.format === "string" ? body.format : null,
    equipment: Array.isArray(body.equipment) ? (body.equipment as string[]) : undefined,
    groupId: body.groupId === undefined || body.groupId === null ? null : (body.groupId as number),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status ?? 400 });
  return NextResponse.json({ series: result.series, skipped: result.skipped }, { status: 201 });
}
