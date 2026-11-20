import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { todayISO } from "@/lib/time";
import { setTravelVisits, travelSetting, travelThisMonth, TRAVEL_DEFAULT_VISITS, TRAVEL_MAX_VISITS, TRAVEL_MIN_KM } from "@/lib/travel-visits";
import { venueZoneOf } from "@/lib/zones";

export const dynamic = "force-dynamic";

/**
 * Travel visits (lib/travel-visits.ts, ADR 0087;
 * docs/features/venue-operations.md#travel-visits): whether the venue takes
 * part, and this month's counts, never who.
 */

async function venueOf(req: NextRequest, raw: unknown) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(raw);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  return denyVenue(admin, venueId) ?? { admin, venueId };
}

async function standing(venueId: number, mayChange: boolean) {
  const row = (await getDb().prepare("SELECT time_zone, lat, lng FROM venues WHERE id = ?").get(venueId)) as
    | { time_zone: string | null; lat: number | null; lng: number | null }
    | undefined;
  const zone = venueZoneOf(row ?? {});
  return {
    setting: await travelSetting(venueId),
    month: await travelThisMonth(venueId, todayISO(zone), zone),
    rules: { minKm: TRAVEL_MIN_KM, maxVisits: TRAVEL_MAX_VISITS, defaultVisits: TRAVEL_DEFAULT_VISITS },
    mayChange,
  };
}

/** `?venueId` → the setting, the rules, this month's visits here and the venue's members' visits elsewhere, and whether this account may change it. */
export async function GET(req: NextRequest) {
  const who = await venueOf(req, req.nextUrl.searchParams.get("venueId"));
  if (who instanceof NextResponse) return who;
  return NextResponse.json(await standing(who.venueId, who.admin.role !== "desk"), { headers: { "Cache-Control": "no-store" } });
}

/** `{ venueId, perMonth }`: take part with that many days a month for each visitor, or stop (`null`), at once (managers). */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const who = await venueOf(req, body?.venueId);
  if (who instanceof NextResponse) return who;
  if (!body || !("perMonth" in body)) return NextResponse.json({ error: "perMonth is required (null to stop)." }, { status: 400 });
  const before = await travelSetting(who.venueId);
  const saved = await setTravelVisits(who.venueId, body.perMonth);
  if (!saved.ok) return NextResponse.json(saved, { status: 400 });
  if (saved.setting.perMonth !== before.perMonth)
    await logFromRequest(req, {
      venueId: who.venueId,
      action: "settings.changed",
      detail: saved.setting.perMonth === null ? "Travel visits: stopped taking part" : `Travel visits: taking part, ${saved.setting.perMonth} days a month for each visitor`,
    });
  return NextResponse.json(await standing(who.venueId, true));
}
