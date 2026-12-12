import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { readJsonObject } from "@/lib/api";
import { describeDateHours, listDateHours, previewDateHours, removeDateHours, setDateHours, type DateHoursRefusal } from "@/lib/date-hours";
import { venueScope } from "@/lib/dated-changes-routes";
import { getCourt, venueHours } from "@/lib/store";
import { todayISO } from "@/lib/time";

export const dynamic = "force-dynamic";

/** A refusal: 409 with the preview where the day is in the way (something to move first, a neighbouring day), else 400 or 404. */
function refused(r: DateHoursRefusal): NextResponse {
  const missing = r.error === "Venue not found." || r.error === "Those special hours are not set.";
  return NextResponse.json({ error: r.error, ...(r.preview ? { preview: r.preview } : {}) }, { status: r.preview ? 409 : missing ? 404 : 400 });
}

/** The venue's special hours for single dates from today (lib/date-hours.ts); the desk may read them. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scoped = await venueScope(req, params);
  if (scoped instanceof NextResponse) return scoped;
  const today = todayISO((await venueHours(scoped.venueId)).zone);
  return NextResponse.json({ dateHours: await listDateHours(scoped.venueId, today) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ date, openMin, closeMin, courtIds?, reason?, preview? }`: hours for that date only, for the whole venue or the
 * resources named (managers). With `preview: true`, what it would do to the day (each resource's hours before and
 * after, the time newly open and shut, what is on the day outside them), nothing saved. Saved, it cancels, moves and
 * refunds nothing: while something to be played falls outside, it is refused (409) with the same preview.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scoped = await venueScope(req, params);
  if (scoped instanceof NextResponse) return scoped;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const asked = { date: body.date, openMin: body.openMin, closeMin: body.closeMin, courtIds: body.courtIds, reason: body.reason };
  if (body.preview === true) {
    const seen = await previewDateHours(scoped.venueId, asked);
    if (!seen.ok) return refused(seen);
    return NextResponse.json({ preview: seen.preview, ...(seen.clash ? { clash: seen.clash } : {}) }, { headers: { "Cache-Control": "no-store" } });
  }
  const done = await setDateHours(scoped.venueId, asked);
  if (!done.ok) return refused(done);
  const listed = await listDateHours(scoped.venueId, done.saved[0].date, done.saved[0].date);
  const where = done.saved[0].courtId === null ? "the whole venue" : listed.filter((h) => done.saved.some((s) => s.id === h.id)).map((h) => h.court).join(", ");
  await logAction(scoped.admin, {
    venueId: scoped.venueId,
    action: "hours.date_set",
    detail: `${describeDateHours(done.saved[0], where)}${done.offersLetGo > 0 ? `; ${done.offersLetGo} waiting-list offer(s) let go` : ""}`,
  });
  return NextResponse.json({ saved: done.saved, preview: done.preview, offersLetGo: done.offersLetGo }, { status: 201 });
}

/** `?ids=1,2`: take hours for single dates away (managers); the date goes back to its usual hours. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scoped = await venueScope(req, params);
  if (scoped instanceof NextResponse) return scoped;
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").map((x) => Number(x.trim()));
  const done = await removeDateHours(scoped.venueId, ids);
  if (!done.ok) return refused(done);
  for (const h of done.removed)
    await logAction(scoped.admin, {
      venueId: scoped.venueId,
      action: "hours.date_removed",
      detail: describeDateHours(h, h.courtId === null ? "the whole venue" : ((await getCourt(h.courtId))?.name ?? `court ${h.courtId}`)),
    });
  return NextResponse.json({ ok: true, removed: done.removed });
}
