import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { getDb } from "@/lib/db";
import { logFromRequest } from "@/lib/activity";
import { region } from "@/lib/region";
import { encodeAddressDetails, parseAddressDetails } from "@/lib/venue-address";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role === "desk") return NextResponse.json({ error: "Manager access required." }, { status: 403, headers });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid venue." }, { status: 400, headers });
  const denied = denyVenue(admin, id);
  if (denied) return denied;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const details = parseAddressDetails(body.addressDetails, region().country);
  if (!Object.hasOwn(body, "addressDetails") || details === undefined || typeof body.address !== "string" || typeof body.area !== "string")
    return NextResponse.json({ error: "Invalid address details or postcode." }, { status: 400, headers });
  const result = await getDb().prepare(`UPDATE venues SET address_details = ?
    WHERE id = ? AND address = ? AND area = ?
    AND NOT EXISTS (SELECT 1 FROM venue_applications a WHERE a.venue_id = venues.id AND a.status = 'pending')`)
    .run(encodeAddressDetails(details, body.address, body.area), id, body.address, body.area);
  if (result.changes !== 1) return NextResponse.json({ error: "Address changed or publication review is pending. Refresh and try again." }, { status: 409, headers });
  await logFromRequest(req, { venueId: id, action: "settings.changed", detail: "Public supplemental address details updated" });
  return NextResponse.json({ addressDetails: details }, { headers });
}
