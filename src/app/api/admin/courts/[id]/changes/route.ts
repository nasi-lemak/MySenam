import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { readJsonObject } from "@/lib/api";
import { listCourtChanges, previewCourtRates, setCourtHoursChange } from "@/lib/dated-changes";
import { MAX_COURTS_TOGETHER, setDatedRatesTogether } from "@/lib/court-batches";
import { getCourt } from "@/lib/store";
import { courtScope, datedRefusal } from "@/lib/dated-changes-routes";

export const dynamic = "force-dynamic";

/** The court's rates and own hours set from later dates, soonest first (ADR 0027). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scoped = await courtScope(req, params);
  if (scoped instanceof NextResponse) return scoped;
  const mine = (await listCourtChanges(scoped.court.venueId)).find((c) => c.courtId === scoped.court.id);
  return NextResponse.json({ rates: mine?.rates ?? [], hours: mine?.hours ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * From a later date (managers), as a whole:
 * `{ kind: "rates", from, offPeakRate, peakRate, memberOffPeakRate?, memberPeakRate?, activities?, peakLights?, alsoCourtIds? }`,
 * the court's rates and its other activities' own rates, and with `peakLights: { ownPeak, lights }` its own peak hours and
 * lights fee from then too (as `PATCH /api/admin/courts/:id` takes them; absent, they stay as they are); bookings already
 * made keep their price. `alsoCourtIds` sets the same for other courts of the venue in the same transaction, all or none,
 * each as its own change (`changes`). With `preview: true` (and `id` for a set being changed), nothing is saved: the
 * answer is what an hour costs from then beside what it costs without it (lib/dated-changes.ts `previewCourtRates`).
 * `{ kind: "hours", from, weekHours }`, its own hours by weekday (null: the venue's), refused with every booking listed
 * while bookings already made on the dates it changes would fall outside them.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scoped = await courtScope(req, params);
  if (scoped instanceof NextResponse) return scoped;
  const { admin, court } = scoped;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (body.kind === "hours") {
    const done = await setCourtHoursChange(court, { from: body.from, weekHours: body.weekHours });
    if (!done.ok) return datedRefusal(done);
    await logAction(admin, { venueId: court.venueId, action: "hours.scheduled", detail: `${court.name}'s own hours from ${done.change.from}: ${done.now}` });
    return NextResponse.json({ change: done.change }, { status: 201 });
  }
  if (body.kind !== "rates") return NextResponse.json({ error: "kind is rates or hours." }, { status: 400 });
  if (body.preview === true) {
    const shown = await previewCourtRates(court, {
      id: typeof body.id === "number" ? body.id : undefined,
      from: body.from,
      offPeakRate: body.offPeakRate,
      peakRate: body.peakRate,
      memberOffPeakRate: body.memberOffPeakRate,
      memberPeakRate: body.memberPeakRate,
      activities: body.activities,
      peakLights: body.peakLights,
    });
    if (!shown.ok) return datedRefusal(shown);
    return NextResponse.json({ days: shown.days }, { headers: { "Cache-Control": "no-store" } });
  }
  // The same rates for other courts of this venue too (every court of a sport), all or none (lib/court-batches.ts).
  const also = body.alsoCourtIds ?? [];
  if (!Array.isArray(also) || also.length >= MAX_COURTS_TOGETHER || !also.every((id) => Number.isInteger(id) && id > 0))
    return NextResponse.json({ error: `alsoCourtIds lists up to ${MAX_COURTS_TOGETHER - 1} other courts.` }, { status: 400 });
  const courts = [court];
  for (const id of new Set(also as number[])) {
    if (id === court.id) continue;
    const other = await getCourt(id);
    if (!other || other.venueId !== court.venueId) return NextResponse.json({ error: "Court not found." }, { status: 404 });
    courts.push(other);
  }
  const done = await setDatedRatesTogether(courts, {
    from: body.from,
    offPeakRate: body.offPeakRate,
    peakRate: body.peakRate,
    memberOffPeakRate: body.memberOffPeakRate,
    memberPeakRate: body.memberPeakRate,
    activities: body.activities,
    peakLights: body.peakLights,
  });
  if (!done.ok) {
    const refused = datedRefusal({ ok: false, error: done.error });
    // Which court refused, where several were asked for: nothing was saved for any of them.
    return done.court ? NextResponse.json({ ...(await refused.json()), court: done.court, courtId: done.courtId }, { status: refused.status }) : refused;
  }
  for (const c of done.changed)
    await logAction(admin, {
      venueId: court.venueId,
      action: "rates.scheduled",
      detail: `${c.court.name} rates from ${c.change.from}: ${c.was} → ${c.now}${courts.length > 1 ? ` (${courts.length} courts at once)` : ""}`,
    });
  return NextResponse.json({ change: done.changed[0].change, changes: done.changed.map((c) => ({ courtId: c.court.id, change: c.change })) }, { status: 201 });
}
