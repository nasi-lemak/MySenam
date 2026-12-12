import { NextRequest, NextResponse } from "next/server";
import { mayShowVenue } from "@/lib/listing";
import { venueActivity, venueQrSvg } from "@/lib/venue-link";
import { readTag, TAG_PARAM } from "@/lib/booking-source";

export const dynamic = "force-dynamic";

/**
 * The venue's own booking link as a QR code (SVG), to print or share; with `?c=`, its campaign tag on it; with
 * `?sport=`, the link for that one of its activities (one it does not offer is left out).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  // A draft is its own staff's to print, nobody else's to find.
  if (!Number.isInteger(id) || !(await mayShowVenue(id, req)).show) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  const sport = await venueActivity(id, req.nextUrl.searchParams.get("sport"));
  return new NextResponse(await venueQrSvg(id, readTag(req.nextUrl.searchParams.get(TAG_PARAM)), sport), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=3600" },
  });
}
