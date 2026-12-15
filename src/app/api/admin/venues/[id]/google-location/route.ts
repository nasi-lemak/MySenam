import { NextRequest, NextResponse } from "next/server";
import { denyVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { logFromRequest } from "@/lib/activity";
import { tellOwnersEach } from "@/lib/owner-alerts";
import { changeVenueGoogleLocation, venueGoogleLocation } from "@/lib/venue-google-location";
import { googleListingHealth } from "@/lib/google-listing-preview";
import { googleDiscoveryEnabled } from "@/lib/google-venue-discovery";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };
async function access(req: NextRequest, ctx: Context) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role === "desk") return NextResponse.json({ error: "Manager access required." }, { status: 403, headers });
  const venueId = Number((await ctx.params).id);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Invalid venue." }, { status: 400, headers });
  const denied = denyVenue(admin, venueId);
  return denied ?? { admin, venueId };
}
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  const location = await venueGoogleLocation(auth.venueId);
  if (!location) return NextResponse.json({ error: "Venue not found." }, { status: 404, headers });
  return NextResponse.json({ ...location, enabled: googleDiscoveryEnabled() }, { headers });
}
export async function POST(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  if (body.action === "check") {
    const current = await venueGoogleLocation(auth.venueId);
    if (!current?.placeId || current.placeId !== body.placeId)
      return NextResponse.json({ error: "The listing changed. Refresh and check again." }, { status: 409, headers });
    return NextResponse.json({ placeId: current.placeId, health: await googleListingHealth(current.placeId) }, { headers });
  }
  const result = await changeVenueGoogleLocation(auth.venueId, body.action, body.placeId, isOwner(auth.admin));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400, headers });
  if (result.changed) {
    await logFromRequest(req, { venueId: auth.venueId, action: "settings.changed",
      detail: result.pending ? "Google listing change requested" : "Google listing review or draft link updated" });
    if (result.pending) await tellOwnersEach(() => ({
      subject: "Venue Google listing change requires review",
      body: "Review the proposed Google listing for venue #" + auth.venueId + " in the venue settings. The current public destination has not changed.",
    }));
  }
  return NextResponse.json({ location: await venueGoogleLocation(auth.venueId) }, { headers });
}
