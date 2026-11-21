import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { carryOn, endSeries, setSeriesGroup } from "@/lib/game-series";

export const dynamic = "force-dynamic";

/**
 * `{ action: "end", callOffUpcoming? }`: the host ends a weekly game; the court bookings stay theirs.
 * `{ action: "group", groupId }`: the group each week's roll call goes to (a group the host is in), or none (null).
 * `{ action: "carryOn", bookingCode }`: the weekly game carried on into another of the host's weekly bookings, its
 * settings and group kept.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const id = Number((await params).id);
  const body = (await req.json().catch(() => null)) as { action?: unknown; callOffUpcoming?: unknown; groupId?: unknown; bookingCode?: unknown } | null;
  if (Number.isInteger(id) && body?.action === "carryOn") {
    if (typeof body.bookingCode !== "string" || !body.bookingCode.trim()) return NextResponse.json({ error: "Which booking?" }, { status: 400 });
    const carried = await carryOn(user.id, id, body.bookingCode);
    if (!carried.ok) return NextResponse.json({ error: carried.error }, { status: carried.status ?? 409 });
    return NextResponse.json({ series: carried.series, skipped: carried.skipped });
  }
  if (Number.isInteger(id) && body?.action === "group") {
    if (body.groupId !== null && !Number.isInteger(body.groupId)) return NextResponse.json({ error: "Which group?" }, { status: 400 });
    const set = await setSeriesGroup(user.id, id, body.groupId as number | null);
    if (!set.ok) return NextResponse.json({ error: set.error }, { status: set.status });
    return NextResponse.json({ series: set.series });
  }
  if (!Number.isInteger(id) || body?.action !== "end") return NextResponse.json({ error: "Which, and what?" }, { status: 400 });
  const done = await endSeries(user.id, id, body.callOffUpcoming === true);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json(done);
}
