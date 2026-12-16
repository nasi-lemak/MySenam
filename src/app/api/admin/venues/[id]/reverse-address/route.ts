import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { logFromRequest } from "@/lib/activity";
import { venueReverseAddressStatus, lookupVenueReverseAddress, saveVenueReverseAddress } from "@/lib/venue-reverse-address";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };
async function access(req: NextRequest, ctx: Context) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role === "desk") return NextResponse.json({ error: "Manager access required." }, { status: 403, headers });
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid venue." }, { status: 400, headers });
  return denyVenue(admin, id) ?? { admin, id };
}
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  const status = await venueReverseAddressStatus(auth.id);
  return NextResponse.json(status ?? { error: "Venue not found." }, { status: status ? 200 : 404, headers });
}
export async function POST(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  if (req.headers.get("sec-fetch-site") === "cross-site" || !req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  if (body.action === "lookup") return NextResponse.json({ match: await lookupVenueReverseAddress(auth.id, auth.admin.id, body) }, { headers });
  if (body.action !== "save") return NextResponse.json({ error: "Invalid action." }, { status: 400, headers });
  const result = await saveVenueReverseAddress(auth.id, auth.admin.id, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409, headers });
  await logFromRequest(req, { venueId: auth.id, action: "settings.changed", detail: "Missing supplemental address fields filled from reviewed independent geocoder suggestion" });
  return NextResponse.json({ addressDetails: result.addressDetails }, { headers });
}
