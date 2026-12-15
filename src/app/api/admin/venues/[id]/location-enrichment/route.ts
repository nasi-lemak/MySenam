import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { logFromRequest } from "@/lib/activity";
import { enrichmentStatus, lookupVenueEnrichment, saveVenueEnrichment } from "@/lib/location-enrichment";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };
async function access(req: NextRequest, ctx: Context) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role === "desk") return NextResponse.json({ error: "Manager access required." }, { status: 403, headers });
  const venueId = Number((await ctx.params).id);
  if (!Number.isSafeInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Invalid venue." }, { status: 400, headers });
  return denyVenue(admin, venueId) ?? { admin, venueId };
}
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  const status = await enrichmentStatus(auth.venueId);
  return NextResponse.json(status ?? { error: "Venue not found." }, { status: status ? 200 : 404, headers });
}
export async function POST(req: NextRequest, ctx: Context) {
  const auth = await access(req, ctx);
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  if (body.action === "lookup") return NextResponse.json({ match: await lookupVenueEnrichment(auth.venueId, auth.admin.id) }, { headers });
  if (body.action !== "save") return NextResponse.json({ error: "Invalid action." }, { status: 400, headers });
  const result = await saveVenueEnrichment(auth.venueId, auth.admin.id, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400, headers });
  await logFromRequest(req, { venueId: auth.venueId, action: "settings.changed",
    detail: "Optional independent location added: " + (result.method === "geoapify" ? "server-verified provider result" : "manager-reported " + result.method) });
  return NextResponse.json({ ok: true, pin: result.pin }, { headers });
}
