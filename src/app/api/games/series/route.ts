import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { mySeries, seriesToCarryInto, startSeries, weeklyBookings } from "@/lib/game-series";
import { invitePrevious, type Level } from "@/lib/games";
import { tickOutbox } from "@/lib/notify";
import { slotStartsAt } from "@/lib/time";
import type { Intensity } from "@/lib/player-profiles";
import { phoneRefusal } from "@/lib/phone-check";
import { refusal } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import type { Who } from "@/lib/who";

export const dynamic = "force-dynamic";

/**
 * The signed-in host's weekly games still going, each with its dates' games and the booking that would carry it on
 * (lib/game-series.ts); and `weeklyBookings`, the host's weekly bookings not yet any weekly game's, to carry one on into.
 * With `?carryInto=SERIES_CODE` (a weekly booking just made): only `{ carry }`, the weekly game it would carry on, or
 * null (B304).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const into = req.nextUrl.searchParams.get("carryInto");
  if (into !== null) return NextResponse.json({ carry: /^[A-Za-z0-9-]{1,40}$/.test(into) ? await seriesToCarryInto(user.id, into) : null });
  return NextResponse.json({ series: await mySeries(user.id), weeklyBookings: await weeklyBookings(user.id) });
}

/**
 * `{ bookingCode, title?, format?, equipment?, spots, level, share, autoAccept, note?, who?, visibility?, waitlist?, intensity?, adultsOnly?, groupId? }`:
 * make one of your weekly bookings a weekly game, a game on each upcoming date (the title its dates' title too); with `groupId`, a group you are in gets
 * each week's roll call (lib/roll-call.ts). With inviteFrom, invite eligible previous players only to the first game;
 * current members of the roll-call group receive its ordinary roll call instead.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const noPhone = await phoneRefusal(user.id);
  if (noPhone) return refusal(noPhone, 403);
  const limited = await rateLimit(req, "booking", "game-series");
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
  // Only after a successful new series creation: never on carry-on, scheduler extension or a rejected retry.
  // The first actual game, not necessarily the booking code picked by the host.
  if (Number.isInteger(body.inviteFrom)) {
    const first = [...result.series.games].sort((a, b) =>
      slotStartsAt(a.date, a.startHour, a.timeZone).getTime() - slotStartsAt(b.date, b.startHour, b.timeZone).getTime() || a.id - b.id
    )[0];
    if (first) {
      const sent = await invitePrevious(user.id, body.inviteFrom as number, first.id, { weeklyFirst: true });
      if (sent.ok) {
        await tickOutbox();
        return NextResponse.json({ series: result.series, skipped: result.skipped, invited: sent.invited }, { status: 201 });
      }
    }
  }
  return NextResponse.json({ series: result.series, skipped: result.skipped }, { status: 201 });
}
